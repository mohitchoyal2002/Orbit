import { z } from "zod";
import { database } from "@/db/connection";
import { invoicePdf } from "@/lib/invoice-pdf";
import { HttpError, visitorCurrency } from "@/lib/operations-access";
import { currencyNames, noSubscription, plans, type Currency, type Payment, type PayMethod, type PlanId, type Subscription } from "@/lib/subscription";
import { billingSetup, subscriptionOpenSql } from "@/lib/subscription-access";

const MINUTE = 60000, HOUR = 60 * MINUTE;
const CHECKOUT_TIME = HOUR;
// Automatic payment is approved for a fixed number of months. Razorpay allows up to ten years.
const MONTHS = 120;
// Razorpay cannot charge these again.
const FINISHED = ["cancelled", "completed", "expired"];

type PaidInvoice = { id: string; invoice: string; email: string; amount: number; paidAt: number; from: number | null; to: number | null };
type Row = {
  id: string; client_id: string; plan: PlanId; live: number; currency: Currency; method: PayMethod | null; status: string; paid_until: number | null;
  started_at: number | null; failed_at: number | null; created_by: string; synced_at: number; created_at: number; open: number;
};

class RazorpayError extends Error { constructor(public status: number) { super(`Razorpay answered ${status || "nothing"}`); } }

async function razorpay(path: string, body?: unknown): Promise<unknown> {
  const { keyId, secret } = billingSetup();
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Basic ${btoa(`${keyId}:${secret}`)}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new RazorpayError(0); });
  if (!response.ok) throw new RazorpayError(response.status);
  return response.json().catch(() => { throw new RazorpayError(response.status); });
}

async function answer<T>(message: string, work: () => Promise<T>) {
  try { return await work(); } catch (error) {
    if (!(error instanceof RazorpayError || error instanceof z.ZodError)) throw error;
    console.error("Razorpay request failed", error instanceof RazorpayError ? error.status : "unexpected answer");
    throw new HttpError(502, message);
  }
}

const seconds = z.number().int().nullish();
const remoteSubscription = z.object({ id: z.string().regex(/^sub_[A-Za-z0-9]+$/), status: z.string().min(1).max(40), paid_count: z.number().int().nullish(), current_end: seconds, payment_method: z.string().max(40).nullish() });
const remoteInvoices = z.object({ items: z.array(z.object({
  id: z.string(), status: z.string().nullish(), payment_id: z.string().nullish(), amount_paid: z.number().int().nullish(), paid_at: seconds,
  billing_start: seconds, billing_end: seconds, customer_details: z.object({ email: z.string().max(254).nullish() }).nullish(),
})) });
const remotePlans = z.object({ items: z.array(z.object({
  id: z.string(), period: z.string(), interval: z.number(), item: z.object({ amount: z.number(), currency: z.string(), active: z.boolean().nullish() }), notes: z.unknown(),
})) });

async function list(clientId: string) {
  return (await database().prepare(`SELECT sub.*,${subscriptionOpenSql()} AS open FROM subscriptions sub WHERE sub.client_id=? AND sub.live=? ORDER BY sub.created_at DESC,sub.id LIMIT 10`)
    .bind(clientId, +billingSetup().live).all<Row>()).results;
}

// Every update passes through here, in any order and any number of times. `at` is when the answer was requested,
// so an older answer that arrives late is ignored.
async function save(row: Row, { status, method = null, paidUntil, payments, at }: { status: string; method?: PayMethod | null; paidUntil: number; payments: PaidInvoice[]; at: number }) {
  const db = database(), now = Date.now();
  const started = status === "authenticated" || status === "active" || paidUntil > now;
  const log = (action: string, only: string) => db.prepare(`INSERT INTO workspace_activity(id,client_id,workspace_name,action,created_at)
    SELECT ?,c.id,c.name,?,? FROM subscriptions s JOIN clients c ON c.id=s.client_id WHERE s.id=? AND s.synced_at<=? AND ${only}`)
    .bind(crypto.randomUUID(), action, now, row.id, at);
  await db.batch([
    ...(started ? [
      log("subscription_started", "s.started_at IS NULL"),
      // Both plans include these. The admin can still turn them off later.
      db.prepare(`UPDATE clients SET tracking_enabled=1,whatsapp_enabled=1 WHERE id=?
        AND EXISTS(SELECT 1 FROM subscriptions s WHERE s.id=? AND s.synced_at<=? AND s.started_at IS NULL)`).bind(row.client_id, row.id, at),
    ] : []),
    ...(status === "cancelled" ? [
      log("subscription_cancelled", "s.started_at IS NOT NULL AND s.failed_at IS NULL AND s.status!='cancelled'"),
      log("subscription_failed", "s.failed_at IS NOT NULL AND s.status!='cancelled'"),
    ] : []),
    // Razorpay can say "created" for a while after a payment that Checkout has already confirmed.
    db.prepare(`UPDATE subscriptions SET status=CASE WHEN ?='created' AND status='authenticated' THEN status ELSE ? END,method=COALESCE(?,method),
      paid_until=NULLIF(MAX(COALESCE(paid_until,0),?),0),started_at=COALESCE(started_at,?),
      failed_at=CASE ? WHEN 'halted' THEN COALESCE(failed_at,?) WHEN 'active' THEN NULL ELSE failed_at END,synced_at=? WHERE id=? AND synced_at<=?`)
      .bind(status, status, method, paidUntil, started ? now : null, status, now, at, row.id, at),
    db.prepare(`INSERT INTO subscription_payments(id,subscription_id,client_id,live,method,amount,paid_at,invoice_id,email,period_start,period_end)
      SELECT json_extract(value,'$.id'),?,?,?,?,json_extract(value,'$.amount'),json_extract(value,'$.paidAt'),json_extract(value,'$.invoice'),
      json_extract(value,'$.email'),json_extract(value,'$.from'),json_extract(value,'$.to') FROM json_each(?) WHERE 1
      ON CONFLICT(id) DO UPDATE SET period_start=COALESCE(period_start,excluded.period_start),period_end=COALESCE(period_end,excluded.period_end)`).bind(row.id, row.client_id, row.live, method ?? row.method ?? "other", JSON.stringify(payments)),
  ]);
}

async function sync(row: Row) {
  const at = Date.now();
  const [subscription, invoices] = await Promise.all([
    razorpay(`subscriptions/${row.id}`).then(value => remoteSubscription.parse(value)),
    razorpay(`invoices?subscription_id=${row.id}&count=100`).then(value => remoteInvoices.parse(value)),
  ]);
  const paid = invoices.items.filter(item => item.status === "paid" && item.payment_id);
  const ends = paid.map(item => item.billing_end ?? 0);
  // The first invoice can be a few seconds behind the subscription.
  if (!paid.length && subscription.status === "active" && subscription.paid_count) ends.push(subscription.current_end ?? 0);
  const time = (value: number | null | undefined) => value ? value * 1000 : null;
  const used = subscription.payment_method?.toLowerCase();
  const method: PayMethod | null = !used ? null : used === "upi" || used === "card" ? used : "other";
  const saved = {
    status: subscription.status, method, paidUntil: Math.max(0, ...ends) * 1000,
    payments: paid.map(item => ({
      id: item.payment_id!, invoice: item.id, email: item.customer_details?.email ?? "", amount: item.amount_paid ?? 0,
      paidAt: time(item.paid_at) ?? at, from: time(item.billing_start), to: time(item.billing_end),
    })),
  };
  await save(row, { ...saved, at });
  // "halted" means every daily retry failed. Cancelling ends the UPI approval, so nothing can be charged later.
  // If this request fails, the next event or page view tries it again.
  if (subscription.status === "halted") {
    await razorpay(`subscriptions/${row.id}/cancel`, { cancel_at_cycle_end: false });
    await save(row, { ...saved, status: "cancelled", at: Date.now() });
  }
}

function needsSync(row: Row, now: number) {
  const age = now - row.synced_at;
  // Someone may have paid and closed the page before it could tell us.
  if (row.status === "created") return now - row.created_at < 2 * CHECKOUT_TIME && age > 4000;
  if (row.status === "authenticated") return age > 4000;
  return !FINISHED.includes(row.status) && age > 10 * MINUTE && (row.status !== "active" || (row.paid_until ?? 0) < now);
}

const working = (row: Row) => ["authenticated", "active", "pending", "paused"].includes(row.status);

type PaymentRow = { id: string; currency: Currency; amount: number; refunded: number; paid_at: number; period_start: number | null; period_end: number | null };

async function paymentsOf(clientId: string): Promise<Payment[]> {
  const { results } = await database().prepare(`SELECT p.id,s.currency,p.amount,p.refunded,p.paid_at,p.period_start,p.period_end FROM subscription_payments p
    JOIN subscriptions s ON s.id=p.subscription_id WHERE p.client_id=? AND p.live=? ORDER BY p.paid_at DESC,p.id LIMIT 200`)
    .bind(clientId, +billingSetup().live).all<PaymentRow>();
  return results.map(row => ({ id: row.id, paidAt: row.paid_at, currency: row.currency, amount: row.amount / 100, refunded: row.refunded / 100, from: row.period_start, to: row.period_end }));
}

const paidIn = (rows: Row[]) => rows.find(row => row.started_at)?.currency;
const payable = (currency: Currency) => currency === "INR" || billingSetup().international;

function describe(rows: Row[], payments: Payment[], currency: Currency, mayCancel: (row: Row) => boolean): Subscription {
  const row = rows.find(working) ?? rows.find(item => item.open) ?? rows.find(item => item.started_at);
  const failed = !!row?.failed_at && !row.open;
  if (!row || (!working(row) && !row.open && !failed)) return { ...noSubscription, currency, payable: payable(currency), payments };
  const state = row.status === "paused" ? "paused" : failed ? "failed"
    : FINISHED.includes(row.status) || row.failed_at ? "ending" : row.status === "pending" || !row.open ? "pending" : "active";
  return { state, plan: row.plan, currency: row.currency, payable: payable(row.currency), method: row.method, open: rows.some(item => item.open), paidUntil: row.paid_until, canCancel: working(row) && mayCancel(row), payments };
}

type Viewer = { user: { id: string; owner: boolean }; role: string };

// Asks Razorpay only when the saved state may be out of date, and keeps the saved state if it does not answer.
export async function readSubscription(clientId: string, { user, role }: Viewer): Promise<Subscription> {
  const local = await visitorCurrency();
  if (!billingSetup().ready) return { ...noSubscription, currency: local, payable: payable(local) };
  let rows = await list(clientId);
  const now = Date.now(), stale = rows.filter(row => needsSync(row, now));
  if (stale.length) {
    await Promise.all(stale.map(row => sync(row).catch(() => console.error("Subscription refresh failed"))));
    rows = await list(clientId);
  }
  return describe(rows, await paymentsOf(clientId), paidIn(rows) ?? local, row => user.owner || role === "admin" || row.created_by === user.id);
}

export async function subscriptionInvoice(clientId: string, paymentId: string) {
  const { live } = billingSetup();
  const row = await database().prepare(`SELECT p.*,s.plan,s.currency,c.name FROM subscription_payments p JOIN subscriptions s ON s.id=p.subscription_id JOIN clients c ON c.id=p.client_id
    WHERE p.id=? AND p.client_id=? AND p.live=?`).bind(paymentId, clientId, +live).first<PaymentRow & { plan: PlanId; method: PayMethod; name: string; invoice_id: string; email: string }>();
  if (!row) throw new HttpError(404, "This invoice was not found.");
  return invoicePdf({
    number: row.invoice_id, payment: row.id, name: row.name, email: row.email, plan: plans.find(plan => plan.id === row.plan)?.name ?? row.plan,
    currency: row.currency, method: row.method, amount: row.amount, refunded: row.refunded, paidAt: row.paid_at, from: row.period_start, to: row.period_end, test: !live,
  });
}

function openBilling() {
  const setup = billingSetup();
  if (!setup.ready) throw new HttpError(503, "Online payment isn’t open yet, so nothing was charged.");
  return setup;
}

async function razorpayPlan({ id, name, prices }: typeof plans[number], currency: Currency) {
  // Every currency here has two decimals.
  const amount = prices[currency] * 100;
  const { items } = remotePlans.parse(await razorpay("plans?count=100"));
  const match = items.find(plan => plan.period === "monthly" && plan.interval === 1 && plan.item.amount === amount && plan.item.currency === currency
    && plan.item.active !== false && (plan.notes as { orbit_plan?: string } | null)?.orbit_plan === id);
  if (match) return match.id;
  return z.object({ id: z.string() }).parse(await razorpay("plans", {
    period: "monthly", interval: 1, item: { name: `OrbitFlow ${name}`, amount, currency }, notes: { orbit_plan: id },
  })).id;
}

// `currency` is what the client saw next to the button. It has to match, so nobody pays a price they were not shown.
export async function startSubscription(clientId: string, planId: PlanId, currency: Currency, userId: string) {
  const setup = openBilling(), plan = plans.find(item => item.id === planId && item.available);
  if (!plan) throw new HttpError(400, "This plan isn’t available yet.");
  if (currency !== (paidIn(await list(clientId)) ?? await visitorCurrency())) throw new HttpError(409, "The price for your region has changed. Refresh the page to see it. Nothing was charged.");
  if (!payable(currency)) throw new HttpError(503, `Payment in ${currencyNames[currency]} isn’t open yet, so nothing was charged.`);
  return answer("Razorpay didn’t answer, so nothing was charged. Please try again.", async () => {
    const now = Date.now();
    const unsettled = (await list(clientId)).filter(row => !FINISHED.includes(row.status) && (row.status !== "created" || now - row.created_at < 2 * CHECKOUT_TIME));
    await Promise.all(unsettled.map(sync));
    const rows = await list(clientId);
    if (rows.some(row => row.open)) throw new HttpError(409, rows.some(working) ? "This workspace already has a subscription. Refresh the page." : "This workspace is still paid for. You can subscribe again when that ends.");
    // An approval that stopped working must not charge again next to the new one.
    for (const row of rows.filter(item => item.status !== "created" && !FINISHED.includes(item.status))) {
      await razorpay(`subscriptions/${row.id}/cancel`, { cancel_at_cycle_end: false });
      await sync(row);
    }
    const checkout = (id: string) => ({ keyId: setup.keyId, subscriptionId: id, currency, test: !setup.live });
    const waiting = (items: Row[]) => items.find(row => row.status === "created" && row.plan === plan.id && row.currency === currency && now - row.created_at < CHECKOUT_TIME - 20 * MINUTE);
    const open = waiting(rows);
    if (open) return checkout(open.id);
    const created = remoteSubscription.parse(await razorpay("subscriptions", {
      plan_id: await razorpayPlan(plan, currency), total_count: MONTHS, quantity: 1, customer_notify: true,
      expire_by: Math.floor((now + CHECKOUT_TIME) / 1000), notes: { orbit_client: clientId, orbit_plan: plan.id },
    }));
    // Two tabs share one subscription, so the same month cannot be paid twice.
    const added = await database().prepare(`INSERT INTO subscriptions(id,client_id,plan,live,currency,created_by,synced_at,created_at) SELECT ?,?,?,?,?,?,?,?
      WHERE NOT EXISTS(SELECT 1 FROM subscriptions WHERE client_id=? AND live=? AND plan=? AND currency=? AND status='created' AND created_at>?) RETURNING id`)
      .bind(created.id, clientId, plan.id, +setup.live, currency, userId, now, now, clientId, +setup.live, plan.id, currency, now - CHECKOUT_TIME + 20 * MINUTE).first<{ id: string }>();
    return checkout(added?.id ?? waiting(await list(clientId))?.id ?? created.id);
  });
}

async function signed(value: BufferSource, signature: string, secret: string) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(signature.match(/../g)!, pair => parseInt(pair, 16)), value);
}

// Checkout signs the payment, so the workspace opens at once. Razorpay itself can need another minute.
export async function confirmSubscription(clientId: string, proof: { subscriptionId: string; paymentId: string; signature: string }) {
  const { secret } = openBilling();
  const find = async () => (await list(clientId)).find(item => item.id === proof.subscriptionId);
  const row = await find();
  if (!row || !await signed(new TextEncoder().encode(`${proof.paymentId}|${row.id}`), proof.signature, secret)) {
    throw new HttpError(400, "This payment could not be checked. If money was deducted, refresh this page in a minute.");
  }
  if (row.status === "created") await save(row, { status: "authenticated", paidUntil: 0, payments: [], at: Date.now() });
  await sync((await find())!).catch(() => console.error("Subscription refresh failed"));
}

// The approval ends at once, so nothing more can be charged. The paid month stays open.
export async function cancelSubscription(clientId: string, { user, role }: Viewer) {
  openBilling();
  const row = (await list(clientId)).find(working);
  if (!row) throw new HttpError(409, "There is no subscription to cancel. Refresh the page.");
  if (!user.owner && role !== "admin" && row.created_by !== user.id) throw new HttpError(403, "Ask a workspace admin to cancel the subscription.");
  await answer("Razorpay didn’t confirm the cancellation. Refresh the page and try again.", async () => {
    // It may already be cancelled there, for example from the client’s UPI app.
    const refused = await razorpay(`subscriptions/${row.id}/cancel`, { cancel_at_cycle_end: false }).then(() => null, (error: unknown) => error);
    await sync(row);
    if (refused && (await list(clientId)).some(item => item.id === row.id && !FINISHED.includes(item.status))) throw refused;
  });
}

const event = z.object({
  event: z.string().max(80),
  payload: z.object({
    subscription: z.object({ entity: z.object({ id: z.string().max(60) }) }).nullish(),
    payment: z.object({ entity: z.object({ id: z.string().max(60), amount_refunded: z.number().int().nonnegative().nullish() }) }).nullish(),
  }),
});

async function readRaw(request: Request, limit = 256 * 1024) {
  const reader = request.body?.getReader(), chunks: Uint8Array[] = [];
  if (!reader) throw new HttpError(400, "Missing body.");
  let size = 0;
  try {
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > limit) throw new HttpError(413, "Payload too large.");
      chunks.push(part.value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

// Razorpay repeats events and sends them out of order, so an event only says which subscription to look up.
// An error here makes Razorpay send the event again.
export async function receiveRazorpayEvent(request: Request) {
  const { ready, live, webhookSecret } = billingSetup();
  if (!ready || !webhookSecret) throw new HttpError(503, "Billing is not connected.");
  const raw = await readRaw(request);
  if (!await signed(raw, request.headers.get("x-razorpay-signature") ?? "", webhookSecret)) throw new HttpError(403, "Invalid signature.");
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new HttpError(400, "Invalid JSON."); }
  const parsed = event.safeParse(json);
  if (!parsed.success) throw new HttpError(400, "Invalid event.");
  const { subscription, payment } = parsed.data.payload, db = database();
  if (payment?.entity.amount_refunded) {
    await db.prepare("UPDATE subscription_payments SET refunded=MIN(amount,MAX(refunded,?)) WHERE id=? AND live=?").bind(payment.entity.amount_refunded, payment.entity.id, +live).run();
  }
  if (parsed.data.event.startsWith("subscription.") && subscription) {
    const row = await db.prepare("SELECT * FROM subscriptions WHERE id=? AND live=?").bind(subscription.entity.id, +live).first<Row>();
    if (row) await sync(row);
  }
}
