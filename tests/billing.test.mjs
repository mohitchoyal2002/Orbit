import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
function prepare(sql) {
  let values = [];
  return {
    bind(...args) { values = args; return this; },
    read() { return { results: sqlite.prepare(sql).all(...values), success: true }; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    async all() { return this.read(); },
    async run() { return { success: true, meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
  };
}
const db = { prepare, async batch(statements) {
  sqlite.exec('BEGIN');
  try { const results = statements.map(statement => statement.read()); sqlite.exec('COMMIT'); return results; }
  catch (err) { sqlite.exec('ROLLBACK'); throw err; }
} };
const keySecret = 'key-secret-for-tests-only', hookSecret = 'webhook-secret-for-tests-only';
const testKeys = { ORBIT_RAZORPAY_KEY_ID: 'rzp_test_FakeKey000001', ORBIT_RAZORPAY_KEY_SECRET: keySecret, ORBIT_RAZORPAY_WEBHOOK_SECRET: hookSecret, ORBIT_RAZORPAY_INTERNATIONAL: '' };
const env = globalThis.__billingEnv = { DB: db, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv, ...testKeys };
globalThis.__billingHeaders = new Headers();
const built = await build({
  stdin: { contents: `export * as api from "./app/api/subscription/route.ts"; export * as hook from "./app/api/subscription/webhook/route.ts"; export * as invoice from "./app/api/subscription/invoice/route.ts";
    export * as operations from "./app/api/operations/route.ts"; export * as whatsapp from "./app/api/whatsapp/route.ts"; export * as tracking from "./app/api/tracking/route.ts"; export * as voice_api from "./app/api/voice/route.ts"; export * as admin from "./app/api/admin/route.ts";
    export * as intake from "./app/api/intake/[client]/route.ts";
    export * as voice from "./lib/voice.ts"; export * as access from "./lib/operations-access.ts"; export * as pages from "./lib/workspace-page.ts";`, resolveDir: new URL('..', import.meta.url).pathname },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24',
  plugins: [{ name: 'billing-test-platform', setup(b) {
    b.onResolve({ filter: /^(cloudflare:workers|next\/headers|next\/navigation)$/ }, args => ({ path: args.path, namespace: 'test-platform' }));
    b.onLoad({ filter: /.*/, namespace: 'test-platform' }, args => ({ loader: 'js', contents: args.path === 'cloudflare:workers' ? 'export const env=globalThis.__billingEnv;'
      : args.path === 'next/headers' ? 'export async function headers(){return globalThis.__billingHeaders;}' : 'export function redirect(to){throw Object.assign(Error("redirect"),{to});}' }));
  } }],
});
const { api, hook, invoice, operations, whatsapp, tracking, voice_api, admin, intake, voice, access, pages } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

// Stands in for Razorpay. No test reaches the network.
const razorpay = { calls: [], plans: [], subscriptions: new Map(), invoices: new Map(), down: false, refuseCancel: false };
const DAY = 86400000, seconds = ms => Math.floor(ms / 1000);
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), method = init.method ?? 'GET', body = init.body ? JSON.parse(init.body) : null;
  assert.equal(url.origin, 'https://api.razorpay.com');
  assert.notEqual(init.redirect, 'error', 'Cloudflare Workers reject this redirect mode');
  assert.equal(init.headers.Authorization, 'Basic ' + btoa(`${env.ORBIT_RAZORPAY_KEY_ID}:${keySecret}`));
  const path = url.pathname.replace('/v1/', '');
  razorpay.calls.push({ method, path, body });
  if (razorpay.down) return Response.json({ error: { code: 'SERVER_ERROR' } }, { status: 500 });
  const refused = () => Response.json({ error: { code: 'BAD_REQUEST_ERROR' } }, { status: 400 });
  if (path === 'plans' && method === 'GET') return Response.json({ items: razorpay.plans });
  if (path === 'plans') { const plan = { id: 'plan_Fake' + (razorpay.plans.length + 1), ...body, item: { ...body.item, active: true } }; razorpay.plans.push(plan); return Response.json(plan); }
  if (path === 'subscriptions') { const item = { id: 'sub_Fake' + (razorpay.subscriptions.size + 1), status: 'created', paid_count: 0, current_end: null, ...body }; razorpay.subscriptions.set(item.id, item); return Response.json(item); }
  if (path === 'invoices') return Response.json({ items: razorpay.invoices.get(url.searchParams.get('subscription_id')) ?? [] });
  const [, id, action] = path.split('/'), item = razorpay.subscriptions.get(id);
  if (!item) return refused();
  if (action === 'cancel') {
    if (razorpay.refuseCancel) return refused();
    if (['cancelled', 'completed', 'expired'].includes(item.status)) return refused();
    assert.deepEqual(body, { cancel_at_cycle_end: false });
    item.status = 'cancelled';
  }
  return Response.json(item);
};
// One paid month, ending `end`.
function charge(id, payment, end = Date.now() + 30 * DAY, status = 'active') {
  const item = razorpay.subscriptions.get(id), { amount } = razorpay.plans.find(plan => plan.id === item.plan_id).item;
  Object.assign(item, { status, paid_count: item.paid_count + 1, current_end: seconds(end) });
  razorpay.invoices.set(id, [{ id: 'inv_' + payment.slice(4), status: 'paid', payment_id: payment, amount_paid: amount, paid_at: seconds(Date.now()), billing_start: seconds(end - 30 * DAY), billing_end: seconds(end), customer_details: { email: 'client@example.test' } }, ...(razorpay.invoices.get(id) ?? [])]);
}

const origin = 'https://orbit.example', count = table => sqlite.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
const auth = (email = 'client@example.test', id = 'member') => { globalThis.__billingHeaders = email ? signedIn(sqlite, email, id) : new Headers(); };
// Signs in again, from this country. The Worker sets this header.
const from = country => { auth(); globalThis.__billingHeaders.set('x-orbit-country', country); };
const owner = () => auth('owner@example.test', 'owner');
const call = (route, payload, headers = {}) => route.POST(new Request(`${origin}/api/test`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...headers }, body: JSON.stringify(payload) }));
const read = (route, client) => route.GET(new Request(`${origin}/api/test?client=${client}`));
const post = (payload, headers) => call(api, payload, headers);
const ok = async (response, status = 200) => { const result = await response.json(); assert.equal(response.status, status, JSON.stringify(result)); return result; };
const state = async client => (await ok(await read(api, client))).subscription;
const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('hex');
const event = (name, entity, { secret = hookSecret, payment } = {}) => {
  const raw = JSON.stringify({ entity: 'event', event: name, payload: { ...(entity ? { subscription: { entity: { id: entity } } } : {}), ...(payment ? { payment: { entity: payment } } : {}) } });
  return hook.POST(new Request(`${origin}/api/subscription/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': sign(raw, secret) }, body: raw }));
};
const proof = (client, id, payment = 'pay_First', secret = keySecret) => ({ action: 'confirm', client, subscriptionId: id, paymentId: payment, signature: sign(`${payment}|${id}`, secret) });
// Makes the saved state old enough to be checked again.
const age = (ms = DAY) => sqlite.prepare('UPDATE subscriptions SET synced_at=synced_at-?').run(ms);

function reset() {
  for (const table of ['platform_settings', 'subscription_payments', 'subscriptions', 'voice_attempts', 'voice_calls', 'voice_settings', 'widget_sites', 'feature_requests', 'coaching_settings', 'workspace_activity', 'leads', 'memberships', 'clients', 'rate_limits']) sqlite.exec(`DELETE FROM ${table}`);
  Object.assign(env, testKeys);
  Object.assign(razorpay, { calls: [], plans: [], subscriptions: new Map(), invoices: new Map(), down: false, refuseCancel: false });
  auth();
}
function member(client, email, user, role) { sqlite.prepare('INSERT INTO memberships(id,client_id,email,user_id,active,role,created_at) VALUES(?,?,?,?,1,?,1)').run(crypto.randomUUID(), client, email, user, role); }
function workspace(role = 'admin', name = 'Purple') {
  const id = crypto.randomUUID();
  sqlite.prepare("INSERT INTO clients(id,name,intake_key_hash,active,tracking_enabled,whatsapp_enabled,created_at) VALUES(?,?,'x',1,0,0,1)").run(id, name);
  member(id, 'client@example.test', 'member', role);
  return id;
}
async function subscribe(client, payment = 'pay_First', end, { currency, method } = {}) {
  const { checkout } = await ok(await post({ action: 'start', client, plan: 'basic', currency }));
  if (method) razorpay.subscriptions.get(checkout.subscriptionId).payment_method = method;
  charge(checkout.subscriptionId, payment, end);
  await ok(await post(proof(client, checkout.subscriptionId, payment)));
  return checkout.subscriptionId;
}

test('client subscriptions with UPI Autopay or a card', async t => {
  await t.test('payment stays closed until Razorpay is set up, and live keys also need the webhook secret', async () => {
    reset(); const client = workspace();
    for (const change of [{ ORBIT_RAZORPAY_KEY_ID: '' }, { ORBIT_RAZORPAY_KEY_SECRET: '' }, { ORBIT_RAZORPAY_KEY_ID: 'rzp_live_FakeKey000001', ORBIT_RAZORPAY_WEBHOOK_SECRET: '' }]) {
      Object.assign(env, testKeys, change);
      assert.match((await ok(await post({ action: 'start', client, plan: 'basic' }), 503)).error, /nothing was charged/);
      assert.equal((await state(client)).state, 'none');
    }
    assert.equal(razorpay.calls.length, 0);
  });

  await t.test('subscribing creates one monthly ₹2,999 plan and shares one unpaid subscription between tabs', async () => {
    reset(); const client = workspace();
    const [first, second] = await Promise.all([post({ action: 'start', client, plan: 'basic' }), post({ action: 'start', client, plan: 'basic' })].map(async item => (await ok(await item)).checkout));
    assert.equal(first.subscriptionId, second.subscriptionId);
    assert.deepEqual(first, { keyId: testKeys.ORBIT_RAZORPAY_KEY_ID, subscriptionId: first.subscriptionId, currency: 'INR', test: true, email: 'client@example.test' });
    assert.equal(razorpay.plans[0].period, 'monthly'); assert.equal(razorpay.plans[0].interval, 1); assert.equal(razorpay.plans[0].item.amount, 299900);
    const plans = razorpay.plans.length;
    assert.equal((await ok(await post({ action: 'start', client, plan: 'basic' }))).checkout.subscriptionId, first.subscriptionId);
    assert.equal(count('subscriptions'), 1);
    await ok(await post({ action: 'start', client: workspace('admin', 'Second'), plan: 'basic' }));
    assert.equal(razorpay.plans.length, plans, 'The saved plan is used again');
    assert.equal((await state(client)).open, false);
  });

  await t.test('invalid, foreign and read-only requests cannot start a payment', async () => {
    reset(); const client = workspace('viewer');
    assert.equal((await post({ action: 'start', client, plan: 'basic' })).status, 403);
    sqlite.prepare("UPDATE memberships SET role='operator'").run();
    assert.equal((await post({ action: 'start', client, plan: 'premium' })).status, 400);
    assert.equal((await post({ action: 'start', client, plan: 'free' })).status, 400);
    assert.equal((await post({ action: 'start', client, plan: 'basic', amount: 1 })).status, 400);
    assert.equal((await post({ action: 'start', client, plan: 'basic' }, { origin: 'https://evil.example' })).status, 403);
    auth('other@example.test', 'other'); assert.equal((await post({ action: 'start', client, plan: 'basic' })).status, 403); assert.equal((await read(api, client)).status, 403);
    auth(null); assert.equal((await post({ action: 'start', client, plan: 'basic' })).status, 401);
    assert.equal(razorpay.calls.length, 0);
  });

  await t.test('a signed payment opens the workspace at once and turns on what the plan includes', async () => {
    reset(); const client = workspace(), other = workspace('admin', 'Other');
    const { checkout } = await ok(await post({ action: 'start', client, plan: 'basic' })), id = checkout.subscriptionId;
    assert.equal((await post(proof(client, id, 'pay_First', 'wrong-secret'))).status, 400);
    assert.equal((await post(proof(other, id))).status, 400);
    assert.equal((await state(client)).open, false);
    // Razorpay can still say "created" here.
    const early = (await ok(await post(proof(client, id)))).subscription;
    assert.deepEqual([early.state, early.open, early.paidUntil, early.canCancel], ['active', true, null, true]);
    assert.deepEqual({ ...sqlite.prepare('SELECT tracking_enabled,whatsapp_enabled FROM clients WHERE id=?').get(client) }, { tracking_enabled: 1, whatsapp_enabled: 1 });
    // A switch the admin turns off afterwards stays off.
    sqlite.prepare('UPDATE clients SET whatsapp_enabled=0 WHERE id=?').run(client);
    charge(id, 'pay_First'); age();
    const later = await state(client);
    assert.equal(later.state, 'active'); assert.ok(later.paidUntil > Date.now() + 29 * DAY);
    assert.equal(sqlite.prepare('SELECT whatsapp_enabled w FROM clients WHERE id=?').get(client).w, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM workspace_activity WHERE action='subscription_started'").get().n, 1);
    assert.deepEqual({ ...sqlite.prepare('SELECT id,amount,refunded,live FROM subscription_payments').get() }, { id: 'pay_First', amount: 299900, refunded: 0, live: 0 });
    assert.equal((await post({ action: 'start', client, plan: 'basic' })).status, 409);
  });

  await t.test('events need a valid signature and are safe to repeat, delay and reorder', async () => {
    reset(); const client = workspace();
    const { checkout: { subscriptionId: id } } = await ok(await post({ action: 'start', client, plan: 'basic' }));
    charge(id, 'pay_First');
    assert.equal((await event('subscription.charged', id, { secret: 'wrong-secret' })).status, 403);
    assert.equal(count('subscription_payments'), 0);
    // The browser closed before it could confirm, so the event alone has to be enough.
    for (let i = 0; i < 3; i++) await ok(await event('subscription.charged', id));
    assert.equal(count('subscription_payments'), 1);
    assert.equal((await state(client)).state, 'active');
    charge(id, 'pay_Second', Date.now() + 60 * DAY); await ok(await event('subscription.charged', id));
    assert.equal(count('subscription_payments'), 2);
    razorpay.subscriptions.get(id).status = 'cancelled';
    await ok(await event('subscription.cancelled', id)); await ok(await event('subscription.activated', id));
    const ended = await state(client);
    assert.deepEqual([ended.state, ended.open, ended.canCancel], ['ending', true, false]);
    await ok(await event('subscription.charged', 'sub_Unknown')); await ok(await event('payment.captured', null));
    razorpay.down = true; assert.equal((await event('subscription.charged', id)).status, 503, 'Razorpay sends it again after an error');
    env.ORBIT_RAZORPAY_WEBHOOK_SECRET = ''; assert.equal((await event('subscription.charged', id)).status, 503);
  });

  await t.test('cancelling stops Autopay at once and keeps the paid month open', async () => {
    reset(); const client = workspace(), id = await subscribe(client);
    member(client, 'staff@example.test', 'staff', 'operator'); auth('staff@example.test', 'staff');
    assert.equal((await state(client)).canCancel, false);
    assert.equal((await post({ action: 'cancel', client })).status, 403);
    auth(); razorpay.down = true;
    assert.equal((await post({ action: 'cancel', client })).status, 502);
    razorpay.down = false; razorpay.refuseCancel = true;
    assert.equal((await post({ action: 'cancel', client })).status, 502);
    razorpay.refuseCancel = false;
    const { subscription } = await ok(await post({ action: 'cancel', client }));
    assert.deepEqual([subscription.state, subscription.open], ['ending', true]);
    assert.equal(razorpay.subscriptions.get(id).status, 'cancelled');
    assert.equal((await post({ action: 'cancel', client })).status, 409);
    assert.equal((await post({ action: 'start', client, plan: 'basic' })).status, 409, 'The paid month is not charged twice');
    sqlite.prepare('UPDATE subscriptions SET paid_until=?').run(Date.now() - 1);
    assert.equal((await state(client)).state, 'none');
    assert.notEqual((await ok(await post({ action: 'start', client, plan: 'basic' }))).checkout.subscriptionId, id);
  });

  await t.test('a subscription cancelled in the UPI app can still be cancelled here', async () => {
    reset(); const client = workspace(), id = await subscribe(client);
    razorpay.subscriptions.get(id).status = 'cancelled';
    assert.equal((await ok(await post({ action: 'cancel', client }))).subscription.state, 'ending');
  });

  await t.test('failed renewals keep a few days of access, then close until a new approval', async () => {
    reset(); const client = workspace(), id = await subscribe(client);
    sqlite.prepare('UPDATE subscriptions SET paid_until=?').run(Date.now() - DAY);
    razorpay.invoices.set(id, []); razorpay.subscriptions.get(id).status = 'pending'; age();
    assert.deepEqual([(await state(client)).state, (await state(client)).open], ['pending', true]);
    assert.equal(razorpay.subscriptions.get(id).status, 'pending', 'Daily retries are still running');
    // Razorpay reports this after the last daily retry. If the cancellation fails, the event has to come again.
    razorpay.subscriptions.get(id).status = 'halted'; razorpay.refuseCancel = true;
    assert.equal((await event('subscription.halted', id)).status, 503);
    assert.deepEqual([(await state(client)).state, (await state(client)).open], ['failed', false]);
    razorpay.refuseCancel = false;
    for (let i = 0; i < 2; i++) await ok(await event('subscription.halted', id));
    assert.equal(razorpay.subscriptions.get(id).status, 'cancelled', 'The old approval must not charge again');
    const failed = await state(client);
    assert.deepEqual([failed.state, failed.open, failed.canCancel, failed.payments.length], ['failed', false, false, 1]);
    assert.deepEqual(sqlite.prepare("SELECT action,COUNT(*) n FROM workspace_activity WHERE action LIKE 'subscription_%' GROUP BY action ORDER BY action").all().map(row => ({ ...row })),
      [{ action: 'subscription_failed', n: 1 }, { action: 'subscription_started', n: 1 }]);
    const next = (await ok(await post({ action: 'start', client, plan: 'basic' }))).checkout.subscriptionId;
    assert.notEqual(next, id);
  });

  await t.test('a retry that goes through keeps the subscription', async () => {
    reset(); const client = workspace(), id = await subscribe(client);
    razorpay.subscriptions.get(id).status = 'pending'; await ok(await event('subscription.pending', id));
    assert.equal((await state(client)).state, 'pending');
    charge(id, 'pay_Second', Date.now() + 60 * DAY); await ok(await event('subscription.charged', id));
    assert.deepEqual([(await state(client)).state, (await state(client)).payments.length], ['active', 2]);
    assert.ok(!razorpay.calls.some(item => item.path.endsWith('/cancel')));
  });

  await t.test('every month has an invoice that only its workspace can download as a PDF', async () => {
    reset(); const client = workspace('viewer', 'Purple (Indore) & Søn'), other = workspace('admin', 'Other');
    const get = (id, payment) => invoice.GET(new Request(`${origin}/api/subscription/invoice?client=${id}&payment=${payment}`));
    sqlite.prepare("UPDATE memberships SET role='operator' WHERE client_id=?").run(client);
    const id = await subscribe(client); charge(id, 'pay_Second', Date.now() + 60 * DAY); await ok(await event('subscription.charged', id));
    sqlite.prepare("UPDATE memberships SET role='viewer' WHERE client_id=?").run(client);
    const { payments } = await state(client);
    assert.deepEqual(payments.map(item => [item.amount, item.refunded]), [[2999, 0], [2999, 0]]);
    assert.ok(payments.every(item => item.to - item.from === 30 * DAY));
    for (const { id: payment } of payments) {
      const response = await get(client, payment), file = Buffer.from(await response.arrayBuffer()).toString('latin1');
      assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'application/pdf');
      assert.match(response.headers.get('content-disposition'), /^attachment; filename="OrbitFlow-invoice-\d{4}-\d\d-\d\d\.pdf"$/);
      assert.match(response.headers.get('cache-control'), /no-store/);
      assert.ok(file.startsWith('%PDF-1.4') && file.endsWith('%%EOF\n'));
      for (const part of [payment, 'inv_' + payment.slice(4), 'Rs. 2,999.00', 'Purple \\(Indore\\) & S\\370n', 'client@example.test', 'Test payment']) assert.ok(file.includes(part), part);
      // A reader finds every object by its byte position.
      const start = Number(file.match(/startxref\n(\d+)/)[1]), offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map(match => Number(match[1]));
      assert.ok(file.startsWith('xref', start)); offsets.forEach((offset, index) => assert.ok(file.startsWith(`${index + 1} 0 obj`, offset)));
    }
    // The built-in PDF fonts cannot print this name, so the email identifies the client.
    sqlite.prepare('UPDATE clients SET name=? WHERE id=?').run('पर्पल', client);
    assert.ok((await (await get(client, 'pay_First')).text()).includes('client@example.test'));
    assert.equal((await get(other, 'pay_First')).status, 404); assert.equal((await get(client, 'pay_Unknown')).status, 404); assert.equal((await get(client, "x' OR 1=1")).status, 400);
    env.ORBIT_RAZORPAY_KEY_ID = 'rzp_live_FakeKey000001'; assert.equal((await get(client, 'pay_First')).status, 404, 'Test invoices disappear with live keys');
    auth('stranger@example.test', 'stranger'); assert.equal((await get(client, 'pay_First')).status, 403);
    auth(null); assert.equal((await get(client, 'pay_First')).status, 401);
  });

  await t.test('every region sees its own currency, and nobody pays a price they were not shown', async () => {
    reset(); const client = workspace(), start = (currency, plan = 'basic') => post({ action: 'start', client, plan, currency });
    for (const [country, currency, name] of [['US', 'USD', 'US dollars'], ['GB', 'GBP', 'British pounds'], ['DE', 'EUR', 'euros'], ['SE', 'EUR', 'euros'], ['AE', 'USD', 'US dollars']]) {
      from(country);
      const { state: now, currency: shown, payable } = await state(client);
      assert.deepEqual([now, shown, payable], ['none', currency, false]);
      assert.equal((await access.listActiveWorkspaces({ id: 'member', email: 'client@example.test' }))[0].currency, currency);
      assert.match((await ok(await start(currency), 503)).error, new RegExp(`Payment in ${name} isn’t open yet, so nothing was charged`));
      assert.equal((await start('INR')).status, 409, 'The rupee price is only for India');
    }
    from('IN'); assert.deepEqual([(await state(client)).currency, (await state(client)).payable], ['INR', true]);
    assert.equal((await start('USD')).status, 409); assert.equal((await start('AUD')).status, 400);
    assert.equal(razorpay.calls.length, 0);
    env.ORBIT_RAZORPAY_INTERNATIONAL = 'on';
    for (const [country, currency, amount] of [['US', 'USD', 4900], ['GB', 'GBP', 3900], ['FR', 'EUR', 4500], ['IN', 'INR', 299900]]) {
      from(country); assert.equal((await state(client)).payable, true);
      const { checkout } = await ok(await start(currency)), plan = razorpay.plans.at(-1);
      assert.equal(checkout.currency, currency);
      assert.deepEqual([plan.item.currency, plan.item.amount, razorpay.subscriptions.get(checkout.subscriptionId).plan_id], [currency, amount, plan.id]);
    }
    assert.equal(razorpay.plans.length, 4);
  });

  await t.test('a card subscription abroad keeps its currency and method everywhere', async () => {
    reset(); const client = workspace(), rupees = workspace('admin', 'Rupees'); env.ORBIT_RAZORPAY_INTERNATIONAL = 'on';
    from('US'); const id = await subscribe(client, 'pay_Dollar', undefined, { currency: 'USD', method: 'card' });
    from('GB'); const pounds = workspace('admin', 'Pounds'); await subscribe(pounds, 'pay_Pound', undefined, { currency: 'GBP', method: 'card' });
    from('DE'); const euros = workspace('admin', 'Euros'); await subscribe(euros, 'pay_Euro', undefined, { currency: 'EUR', method: 'card' });
    from('IN'); await subscribe(rupees, 'pay_Rupee', undefined, { currency: 'INR', method: 'upi' });
    // A trip, or a colleague in India, does not change what this workspace pays.
    const saved = await state(client);
    assert.deepEqual([saved.state, saved.currency, saved.method, saved.payments[0].amount, saved.payments[0].currency], ['active', 'USD', 'card', 49, 'USD']);
    for (const [workspaceId, payment, amount, method] of [[client, 'pay_Dollar', '$49.00', 'Card'], [pounds, 'pay_Pound', '\\24339.00', 'Card'], [euros, 'pay_Euro', '\\20045.00', 'Card'], [rupees, 'pay_Rupee', 'Rs. 2,999.00', 'UPI Autopay']]) {
      const file = await (await invoice.GET(new Request(`${origin}/api/subscription/invoice?client=${workspaceId}&payment=${payment}`))).text();
      for (const part of [amount, `(${method})`]) assert.ok(file.includes(part), `${payment} ${part}`);
    }
    await ok(await event('refund.processed', null, { payment: { id: 'pay_Dollar', amount_refunded: 950 } }));
    owner();
    const { revenue, abroad } = (await ok(await admin.GET(new Request(`${origin}/api/admin`)))).subscriptions;
    assert.equal(revenue, 2999, 'Other currencies are never added to rupees');
    assert.deepEqual(abroad, [{ currency: 'USD', amount: 39.5 }, { currency: 'GBP', amount: 39 }, { currency: 'EUR', amount: 45 }]);
    from('IN'); await ok(await post({ action: 'cancel', client }));
    assert.equal(razorpay.subscriptions.get(id).status, 'cancelled');
    sqlite.prepare('UPDATE subscriptions SET paid_until=? WHERE id=?').run(Date.now() - 1, id);
    assert.deepEqual([(await state(client)).state, (await state(client)).currency], ['none', 'USD']);
    assert.equal((await post({ action: 'start', client, plan: 'basic', currency: 'INR' })).status, 409);
    await ok(await post({ action: 'start', client, plan: 'basic', currency: 'USD' }));
  });

  await t.test('a missed event does not close a paying workspace', async () => {
    reset(); const client = workspace(), id = await subscribe(client);
    sqlite.prepare('UPDATE subscriptions SET paid_until=?').run(Date.now() - 20 * DAY); age();
    razorpay.down = true; assert.equal((await state(client)).open, false);
    razorpay.down = false; charge(id, 'pay_Second');
    assert.deepEqual([(await state(client)).state, (await state(client)).open], ['active', true]);
  });

  await t.test('a client needs a subscription, while the owner, demos and lead capture stay open', async () => {
    reset(); const client = workspace(), demo = workspace('admin', 'Demo');
    sqlite.prepare("INSERT INTO coaching_settings(client_id,is_demo,created_at) VALUES(?,1,1)").run(demo);
    // Nobody is locked out while payment is closed, because nobody could pay.
    env.ORBIT_RAZORPAY_KEY_ID = ''; await ok(await read(operations, client)); env.ORBIT_RAZORPAY_KEY_ID = testKeys.ORBIT_RAZORPAY_KEY_ID;
    const site = crypto.randomUUID();
    sqlite.prepare('UPDATE clients SET tracking_enabled=1,whatsapp_enabled=1').run();
    sqlite.prepare("INSERT INTO voice_settings(client_id,admin_enabled,updated_at,updated_by) VALUES(?,1,1,'x')").run(client);
    sqlite.prepare("INSERT INTO widget_sites(id,client_id,name,origins,privacy_url,courses,created_at,updated_at) VALUES(?,?,'Site','[]','https://example.test/privacy','[]',1,1)").run(site, client);
    const views = [() => read(operations, client), () => read(whatsapp, client), () => read(voice_api, client), () => tracking.GET(new Request(`${origin}/api/tracking?site=${site}`))];
    const sites = async () => (await ok(await tracking.GET(new Request(`${origin}/api/tracking`)))).sites.length;
    for (const view of views) assert.equal((await view()).status, 402);
    assert.equal(await sites(), 0);
    assert.equal((await call(operations, { action: 'request', client, category: 'Billing', description: 'A locked workspace cannot save this.' })).status, 402);
    await ok(await read(operations, demo));
    sqlite.prepare('UPDATE clients SET intake_key_hash=? WHERE id=?').run(createHash('sha256').update('orb_test-intake-key-that-is-long-enough-to-use').digest('hex'), client);
    const lead = { externalRef: 'locked-lead', name: 'New Lead', email: 'lead@example.test', phone: '', brief: 'Sent while the workspace is locked.', consentEvidence: '', consentAt: null };
    const saved = await intake.POST(new Request(`${origin}/api/intake/${client}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer orb_test-intake-key-that-is-long-enough-to-use' }, body: JSON.stringify(lead) }), { params: Promise.resolve({ client }) });
    assert.equal(saved.status, 201, 'New leads are still saved while the workspace is locked');
    await assert.rejects(pages.openWorkspace('/portal', client), error => error.to === `/subscription?client=${client}`);
    assert.equal((await pages.openWorkspace('/subscription', client)).workspace.id, client);
    assert.equal((await state(client)).open, false);
    // Someone with a second, open workspace starts there.
    assert.equal((await pages.openWorkspace('/portal', undefined)).requested, demo);
    await assert.rejects(pages.openWorkspace('/portal', crypto.randomUUID()), error => error.to === `/portal?client=${demo}`);
    owner();
    for (const view of views) await ok(await view());
    assert.equal(await sites(), 1);
    for (const path of ['/portal', '/whatsapp', '/tracking', '/calling']) assert.equal((await pages.openWorkspace(path, client)).workspace.id, client);
    await ok(await call(operations, { action: 'request', client, category: 'Billing', description: 'The owner can work in any workspace.' }));
    auth(); await subscribe(client);
    for (const view of views) await ok(await view());
    assert.equal(await sites(), 1);
    assert.equal((await pages.openWorkspace('/portal', client)).workspace.id, client);
    // The month ends without a new payment.
    sqlite.prepare("UPDATE subscriptions SET status='cancelled',paid_until=?").run(Date.now() - 1);
    for (const view of views) assert.equal((await view()).status, 402);
    sqlite.prepare("UPDATE subscriptions SET paid_until=?").run(Date.now() + DAY);
    assert.equal((await access.listActiveWorkspaces({ id: 'member', email: 'client@example.test' })).find(item => item.id === client).subscribed, 1);
    env.ORBIT_RAZORPAY_KEY_ID = ''; await ok(await read(operations, client));
  });

  await t.test('only the studio owner can turn the lock off and on again', async () => {
    reset(); const client = workspace();
    const lock = enabled => call(admin, { action: 'subscriptionLock', enabled });
    const saved = async () => (await ok(await admin.GET(new Request(`${origin}/api/admin`)))).subscriptions.locked;
    assert.equal((await lock(false)).status, 403);
    auth(null); assert.equal((await lock(false)).status, 401);
    owner(); assert.equal((await lock('off')).status, 400); assert.equal(await saved(), true);
    await ok(await lock(false)); await ok(await lock(false)); assert.equal(await saved(), false);
    auth(); await ok(await read(operations, client)); assert.equal((await pages.openWorkspace('/portal', client)).workspace.locked, 0);
    owner(); await ok(await lock(true)); assert.equal(await saved(), true);
    auth(); assert.equal((await read(operations, client)).status, 402);
    await assert.rejects(pages.openWorkspace('/portal', client), error => error.to === `/subscription?client=${client}`);
    assert.deepEqual(sqlite.prepare("SELECT action,workspace_name FROM workspace_activity ORDER BY created_at,rowid").all().map(row => ({ ...row })),
      ['off', 'on'].map(value => ({ action: `subscription_lock_${value}`, workspace_name: 'All workspaces' })));
  });

  await t.test('a locked workspace places no automatic calls, and they continue after payment', async () => {
    reset(); const client = workspace(), now = Date.now();
    sqlite.prepare("INSERT INTO voice_settings(client_id,admin_enabled,client_enabled,test_mode,business_context,role_context,start_hour,end_hour,updated_at,updated_by) VALUES(?,1,1,0,'A business used only for this test.','Follow up on the enquiry.',0,24,?,'x')").run(client, now);
    sqlite.prepare("INSERT INTO leads(id,client_id,external_ref,payload_hash,name,email,phone,brief,call_consent_at,call_consent_evidence,created_at,updated_at) VALUES('lead',?,'r','x','Test','t@example.test','+447700900001','Test',?,'Agreed to an AI call in this test.',?,?)").run(client, now - 1000, now, now);
    sqlite.prepare("INSERT INTO voice_calls(id,client_id,lead_id,phone,status,next_at,expires_at,created_at,updated_at) VALUES('call',?,'lead','+447700900001','queued',?,?,?,?)").run(client, now - 1000, now + DAY, now, now);
    env.ORBIT_VOICE_CONNECTORS_JSON = JSON.stringify({ [client]: { apiKey: 'synthetic-key-not-real', orgId: 'test-org', workspaceId: 'test-workspace', appId: 'test-agent', appVersion: 3, connectionId: 'test-telephone', agentPhoneNumber: '+918000000001', templateReady: true } });
    let calls = 0; const transport = async () => { calls++; return Response.json({ attempt_id: 'synthetic' }); };
    await voice.processVoiceCalls(undefined, transport, now); assert.equal(calls, 0);
    assert.equal(sqlite.prepare("SELECT status FROM voice_calls").get().status, 'queued');
    await voice.processVoiceCalls(client, transport, now); assert.equal(calls, 0, 'A new enquiry must not start the call either');
    await subscribe(client);
    await voice.processVoiceCalls(undefined, transport, now); assert.equal(calls, 1);
    // The owner can still call from a workspace without a subscription.
    sqlite.exec("DELETE FROM voice_attempts; DELETE FROM subscription_payments; DELETE FROM subscriptions; UPDATE voice_calls SET status='queued',attempts=0");
    await voice.processVoiceCalls(client, transport, now, true); assert.equal(calls, 2);
    delete env.ORBIT_VOICE_CONNECTORS_JSON;
  });

  await t.test('the admin totals count real clients, subtract refunds and never mix test money with live money', async () => {
    reset(); const client = workspace(); workspace('admin', 'Unpaid'); await subscribe(client);
    owner();
    const totals = async () => (await ok(await admin.GET(new Request(`${origin}/api/admin`)))).subscriptions;
    assert.deepEqual(await totals(), { subscribed: 1, revenue: 2999, abroad: [], test: true, locked: true });
    await ok(await event('refund.processed', null, { payment: { id: 'pay_First', amount_refunded: 99900 } }));
    await ok(await event('refund.processed', null, { payment: { id: 'pay_First', amount_refunded: 50000 } }));
    assert.equal((await totals()).revenue, 2000);
    env.ORBIT_RAZORPAY_KEY_ID = 'rzp_live_FakeKey000001';
    assert.deepEqual(await totals(), { subscribed: 0, revenue: 0, abroad: [], test: false, locked: true });
    auth(); assert.equal((await state(client)).open, false);
    env.ORBIT_RAZORPAY_KEY_ID = ''; owner(); assert.equal(await totals(), undefined);
  });

  await t.test('keys never appear in an answer', async () => {
    reset(); const client = workspace();
    const text = await (await post({ action: 'start', client, plan: 'basic' })).text() + await (await read(api, client)).text();
    assert.ok(!text.includes(keySecret) && !text.includes(hookSecret));
  });
});
