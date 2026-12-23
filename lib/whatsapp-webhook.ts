import { z } from "zod";
import { database, runtimeConfig } from "@/db/connection";
import { isStop } from "@/lib/coaching";
import { verifySignature } from "@/lib/coaching-whatsapp";
import { hashValue } from "@/lib/enquiries";
import { HttpError } from "@/lib/operations-access";
import { metaSetup, raiseAccountProblem } from "@/lib/whatsapp-meta";
import { accountProblem } from "@/lib/whatsapp-shared";

const MAX_BYTES = 3 * 1024 * 1024;

export async function verifyWebhook(request: Request) {
  const query = new URL(request.url).searchParams, expected = runtimeConfig().ORBIT_META_WEBHOOK_TOKEN ?? "";
  if (!metaSetup().ready || query.get("hub.mode") !== "subscribe" || await hashValue(query.get("hub.verify_token") ?? "") !== await hashValue(expected)) {
    throw new HttpError(403, "Webhook verification failed.");
  }
  return new Response((query.get("hub.challenge") ?? "").slice(0, 1000), { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" } });
}

async function readBody(request: Request) {
  if (!request.body) throw new HttpError(400, "Missing body.");
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new HttpError(413, "Payload too large.");
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

const id = z.string().max(250), text = z.string().transform(value => value.slice(0, 8192)), stamp = z.coerce.number().int().positive();
const payload = z.object({ object: z.literal("whatsapp_business_account"), entry: z.array(z.object({ id, changes: z.array(z.object({ field: z.string(), value: z.unknown() })) })) });
const metadata = z.object({ phone_number_id: id });
const contact = z.object({ wa_id: id.nullish(), user_id: id.nullish(), profile: z.object({ name: z.string().nullish() }).nullish() });
const file = z.object({ id: id.optional(), caption: text.optional(), filename: text.optional() });
const content = {
  id, timestamp: stamp, type: z.string().max(40), text: z.object({ body: text }).optional(), button: z.object({ text }).optional(),
  interactive: z.object({ button_reply: z.object({ title: text }).optional(), list_reply: z.object({ title: text }).optional() }).optional(),
  image: file.optional(), video: file.optional(), audio: file.optional(), document: file.optional(), sticker: file.optional(),
  reaction: z.object({ emoji: z.string().max(40).optional() }).optional(), location: z.object({ name: text.optional(), address: text.optional() }).optional(),
};
const incoming = z.object({ ...content, from: z.string().regex(/^\d{6,15}$/).optional(), from_user_id: id.optional(), group_id: id.optional() });
const echo = z.object({ ...content, to: z.string().regex(/^\d{6,15}$/).optional(), to_user_id: id.optional() });
const status = z.object({
  id, status: z.string(), biz_opaque_callback_data: id.optional(), recipient_user_id: id.optional(), errors: z.array(z.object({ code: z.number() })).optional(),
  pricing: z.object({ type: z.string().max(40), category: z.string().max(40) }).optional().catch(undefined),
});
const messagesValue = z.object({ metadata, contacts: z.array(contact).optional(), messages: z.array(z.unknown()).optional(), statuses: z.array(z.unknown()).optional() });
const echoesValue = z.object({ metadata, message_echoes: z.array(z.unknown()) });
const preferencesValue = z.object({ metadata, user_preferences: z.array(z.object({ wa_id: id.optional(), user_id: id.optional(), value: z.string(), timestamp: stamp })) });
const templateValue = z.object({ event: z.string(), message_template_name: z.string(), message_template_language: z.string(), reason: z.string().nullish() });
const categoryValue = z.object({ message_template_name: z.string(), message_template_language: z.string(), new_category: z.string() });
const accountValue = z.object({ event: z.string(), waba_info: z.object({ waba_id: id.optional() }).optional() });

// Meta sends every connected client's events to this one address. The phone number ID decides the workspace.
export async function receiveWebhook(request: Request) {
  if (!metaSetup().ready) throw new HttpError(403, "WhatsApp is not set up.");
  const raw = await readBody(request);
  if (!await verifySignature(raw, request.headers.get("x-hub-signature-256") ?? "", runtimeConfig().ORBIT_META_APP_SECRET!)) throw new HttpError(403, "Invalid webhook signature.");
  let json: unknown;
  try { json = JSON.parse(new TextDecoder().decode(raw)); } catch { throw new HttpError(400, "Invalid JSON."); }
  const event = payload.safeParse(json);
  if (!event.success) throw new HttpError(400, "Invalid WhatsApp event.");
  for (const entry of event.data.entry) {
    for (const change of entry.changes) await receiveChange(entry.id, change.field, change.value);
  }
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

const workspaceFor = async (phoneId: string) =>
  (await database().prepare("SELECT client_id FROM whatsapp_accounts WHERE phone_id=?").bind(phoneId).first<{ client_id: string }>())?.client_id;

// Unknown shapes are skipped: refusing them would make Meta resend the whole batch for days.
async function receiveChange(wabaId: string, field: string, value: unknown) {
  if (field === "messages") {
    const data = messagesValue.safeParse(value);
    const clientId = data.success && await workspaceFor(data.data.metadata.phone_number_id);
    if (!data.success || !clientId) return;
    for (const item of data.data.messages ?? []) {
      const message = incoming.safeParse(item);
      if (!message.success || message.data.group_id || (!message.data.from && !message.data.from_user_id)) continue;
      const { from, from_user_id: userId } = message.data;
      const profile = data.data.contacts?.find(item => (userId && item.user_id === userId) || (from && item.wa_id === from))?.profile?.name ?? "";
      await receiveMessage(clientId, { phone: from ? `+${from}` : null, userId: userId ?? null, name: profile.trim().slice(0, 100) }, message.data);
    }
    for (const item of data.data.statuses ?? []) {
      const update = status.safeParse(item);
      if (update.success) await receiveStatus(clientId, update.data);
    }
  } else if (field === "smb_message_echoes") {
    const data = echoesValue.safeParse(value);
    const clientId = data.success && await workspaceFor(data.data.metadata.phone_number_id);
    if (!data.success || !clientId) return;
    for (const item of data.data.message_echoes) {
      const message = echo.safeParse(item);
      if (!message.success || (!message.data.to && !message.data.to_user_id)) continue;
      await saveMessage(clientId, await findContact(clientId, { phone: message.data.to ? `+${message.data.to}` : null, userId: message.data.to_user_id ?? null, name: "" }), "app", message.data);
    }
  } else if (field === "user_preferences") {
    const data = preferencesValue.safeParse(value);
    const clientId = data.success && await workspaceFor(data.data.metadata.phone_number_id);
    if (!data.success || !clientId) return;
    for (const item of data.data.user_preferences) {
      if (!item.wa_id && !item.user_id) continue;
      const contactId = await findContact(clientId, { phone: item.wa_id ? `+${item.wa_id}` : null, userId: item.user_id ?? null, name: "" });
      if (item.value === "stop") await stopOffers(clientId, contactId, "whatsapp", item.timestamp * 1000);
      // Turning offers back on in WhatsApp only undoes the same switch, never a STOP reply.
      else if (item.value === "resume") await database().prepare("UPDATE whatsapp_contacts SET opted_out_at=NULL,opt_out_source=NULL WHERE id=? AND opt_out_source='whatsapp'").bind(contactId).run();
    }
  } else if (field === "message_template_status_update") {
    const data = templateValue.safeParse(value);
    if (!data.success) return;
    const next = ({ REINSTATED: "APPROVED" } as Record<string, string>)[data.data.event] ?? data.data.event;
    if (!["APPROVED", "REJECTED", "PENDING", "IN_APPEAL", "PAUSED", "DISABLED", "DELETED", "PENDING_DELETION", "ARCHIVED"].includes(next)) return;
    await updateTemplate(wabaId, data.data.message_template_name, data.data.message_template_language, "status=?,reason=?", [next, data.data.reason && data.data.reason !== "NONE" ? data.data.reason : null]);
  } else if (field === "template_category_update") {
    const data = categoryValue.safeParse(value);
    if (data.success) await updateTemplate(wabaId, data.data.message_template_name, data.data.message_template_language, "category=?", [data.data.new_category]);
  } else if (field === "account_update") {
    const data = accountValue.safeParse(value);
    if (!data.success || !["PARTNER_REMOVED", "ACCOUNT_DELETED"].includes(data.data.event)) return;
    const rows = await database().prepare("SELECT client_id FROM whatsapp_accounts WHERE waba_id=? AND token IS NOT NULL").bind(data.data.waba_info?.waba_id ?? wabaId).all<{ client_id: string }>();
    for (const row of rows.results) await raiseAccountProblem(row.client_id, "removed");
  }
}

async function updateTemplate(wabaId: string, name: string, language: string, change: string, values: (string | null)[]) {
  await database().prepare(`UPDATE whatsapp_templates SET ${change},updated_at=? WHERE name=? AND language=? AND client_id IN (SELECT client_id FROM whatsapp_accounts WHERE waba_id=?)`)
    .bind(...values, Date.now(), name, language, wabaId).run();
}

type Person = { phone: string | null; userId: string | null; name: string };
async function findContact(clientId: string, { phone, userId, name }: Person) {
  const db = database();
  const find = () => db.prepare("SELECT id FROM whatsapp_contacts WHERE client_id=? AND (phone=? OR user_id=?) ORDER BY phone IS NULL LIMIT 1").bind(clientId, phone, userId).first<{ id: string }>();
  let row = await find();
  if (!row) {
    await db.prepare("INSERT OR IGNORE INTO whatsapp_contacts(id,client_id,phone,user_id,name,created_at) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(), clientId, phone, userId, name, Date.now()).run();
    row = await find();
  }
  // The two identifiers may reach us at different times. IGNORE keeps an older duplicate from failing the event.
  await db.prepare("UPDATE OR IGNORE whatsapp_contacts SET phone=COALESCE(phone,?),user_id=COALESCE(user_id,?),name=CASE WHEN ?!='' THEN ? ELSE name END WHERE id=?").bind(phone, userId, name, name, row!.id).run();
  return row!.id;
}

function readContent(message: z.infer<typeof incoming> | z.infer<typeof echo>) {
  const words = message.text?.body ?? message.button?.text ?? message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title;
  if (words !== undefined) return { kind: "text", body: words, mediaId: null };
  for (const kind of ["image", "video", "audio", "document", "sticker"] as const) {
    const media = message[kind];
    if (media) return { kind, body: media.caption ?? media.filename ?? "", mediaId: media.id ?? null };
  }
  if (message.type === "reaction") return { kind: "reaction", body: message.reaction?.emoji ?? "", mediaId: null };
  if (message.type === "location") return { kind: "location", body: [message.location?.name, message.location?.address].filter(Boolean).join(", "), mediaId: null };
  return { kind: message.type === "contacts" ? "contacts" : "unsupported", body: "", mediaId: null };
}

async function saveMessage(clientId: string, contactId: string, direction: "inbound" | "app", message: z.infer<typeof incoming> | z.infer<typeof echo>) {
  // Edits, deletions and number changes arrive as messages too, but there is nothing to show for them.
  if (["system", "edit", "revoke"].includes(message.type)) return null;
  const { kind, body, mediaId } = readContent(message), db = database(), now = Date.now(), at = Math.min(message.timestamp * 1000, now);
  await db.batch([
    db.prepare(`INSERT INTO whatsapp_messages(id,client_id,contact_id,direction,kind,body,media_id,status,provider_id,send_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`)
      .bind(await hashValue(`whatsapp:${clientId}:${message.id}`), clientId, contactId, direction, kind, body, mediaId, direction === "inbound" ? "received" : "sent", message.id, at, at, now),
    db.prepare(`UPDATE whatsapp_contacts SET last_message_at=MAX(COALESCE(last_message_at,0),?)${direction === "inbound" ? ",last_inbound_at=MAX(COALESCE(last_inbound_at,0),?)" : ""} WHERE id=?`)
      .bind(at, ...(direction === "inbound" ? [at] : []), contactId),
  ]);
  return { body, at };
}

async function receiveMessage(clientId: string, person: Person, message: z.infer<typeof incoming>) {
  const contactId = await findContact(clientId, person);
  const saved = await saveMessage(clientId, contactId, "inbound", message);
  if (saved && (isStop(saved.body) || /^stop\s+(promotions|offers|marketing|messages)\b/i.test(saved.body.trim()))) await stopOffers(clientId, contactId, "reply", saved.at);
}

async function stopOffers(clientId: string, contactId: string, source: "reply" | "whatsapp", at: number) {
  const db = database(), now = Date.now();
  await db.batch([
    db.prepare(`UPDATE whatsapp_contacts SET opted_out_at=COALESCE(opted_out_at,?),opt_out_source=CASE WHEN opt_out_source='reply' THEN 'reply' ELSE ? END WHERE id=? AND client_id=?`).bind(at, source, contactId, clientId),
    db.prepare("UPDATE whatsapp_messages SET status='cancelled',error_code='opted_out',updated_at=? WHERE client_id=? AND contact_id=? AND kind='template' AND status IN ('queued','retry')").bind(now, clientId, contactId),
    ...(source === "reply" ? [db.prepare("UPDATE leads SET opted_out_at=COALESCE(opted_out_at,?),updated_at=? WHERE client_id=? AND phone=(SELECT phone FROM whatsapp_contacts WHERE id=?)").bind(at, now, clientId, contactId)] : []),
  ]);
}

async function receiveStatus(clientId: string, update: z.infer<typeof status>) {
  const next = ["sent", "delivered", "read", "failed"].includes(update.status) ? update.status : null;
  if (!next) return;
  const db = database(), code = next === "failed" ? String(update.errors?.[0]?.code ?? "unknown_failure") : null;
  const charge = update.pricing ? update.pricing.type === "regular" ? update.pricing.category : "free" : null;
  // Meta can repeat or reorder reports, so a message only ever moves forward.
  const row = await db.prepare(`UPDATE whatsapp_messages SET
      status=CASE WHEN status='read' OR ?='read' THEN 'read' WHEN status='delivered' OR ?='delivered' THEN 'delivered' WHEN status='failed' OR ?='failed' THEN 'failed' ELSE 'sent' END,
      error_code=CASE WHEN ?='failed' AND status NOT IN ('delivered','read') THEN ? WHEN ? IN ('delivered','read') OR status IN ('needs_review','sending') THEN NULL ELSE error_code END,
      provider_id=COALESCE(provider_id,?),charge=COALESCE(?,charge),updated_at=? WHERE client_id=? AND direction='outbound' AND (provider_id=? OR id=?) RETURNING contact_id`)
    .bind(next, next, next, next, code, next, update.id, charge, Date.now(), clientId, update.id, update.biz_opaque_callback_data ?? "").first<{ contact_id: string }>();
  if (!row) return;
  if (update.recipient_user_id) await db.prepare("UPDATE OR IGNORE whatsapp_contacts SET user_id=? WHERE id=? AND user_id IS NULL").bind(update.recipient_user_id, row.contact_id).run();
  if (code === "131050") await stopOffers(clientId, row.contact_id, "whatsapp", Date.now());
  else if (code && accountProblem(code) && accountProblem(code) !== "template") await raiseAccountProblem(clientId, code);
}
