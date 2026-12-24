import { database } from "@/db/connection";
import { HttpError } from "@/lib/operations-access";
import { workspaceOpenSql } from "@/lib/subscription-access";
import { monthStart, offerAllowance, offerLimit, offersAllowed, offerSent, reachable } from "@/lib/whatsapp";
import { graph, MetaError, raiseAccountProblem, unseal } from "@/lib/whatsapp-meta";
import { accountProblem, fillTemplate, offerShortage, REPLY_WINDOW, templateVariables, type WhatsAppChat, type WhatsAppMessage } from "@/lib/whatsapp-shared";

const HOUR = 3600000;
const BATCH = 15;
// "{name}" stands for the contact's own name until each message is built.
const NAME = "{name}";
type SavedTemplate = { id: string; name: string; language: string; format: string; category: string; values: Record<string, string> };

const newest = "SELECT l.name FROM leads l WHERE l.client_id=k.client_id AND l.phone=k.phone ORDER BY l.created_at DESC,l.id LIMIT 1";
const contactName = `COALESCE((${newest}),NULLIF(k.name,''),k.phone,'WhatsApp contact')`;
const stopped = "(k.opted_out_at IS NOT NULL OR EXISTS(SELECT 1 FROM leads o WHERE o.client_id=k.client_id AND o.phone=k.phone AND o.opted_out_at IS NOT NULL))";
const stoppedAt = "COALESCE(k.opted_out_at,(SELECT MIN(o.opted_out_at) FROM leads o WHERE o.client_id=k.client_id AND o.phone=k.phone))";

// D1 rejects LIKE patterns over 50 bytes, which a Hindi name can pass, so searches use instr.
// Campaign messages don’t move a chat up the list: otherwise each campaign would bury the real conversations.
export async function listChats(clientId: string, search = ""): Promise<WhatsAppChat[]> {
  const digits = search.replace(/\D/g, "");
  const rows = (await database().prepare(`SELECT * FROM (SELECT k.id,${contactName} AS name,k.phone,${stoppedAt} AS opted_out_at,k.last_inbound_at,k.last_message_at,
      (SELECT COUNT(*) FROM whatsapp_messages m WHERE m.client_id=k.client_id AND m.contact_id=k.id AND m.direction='inbound' AND m.updated_at>COALESCE(k.read_at,0)) AS unread,
      (SELECT json_object('body',substr(m.body,1,140),'kind',m.kind,'direction',m.direction) FROM whatsapp_messages m WHERE m.client_id=k.client_id AND m.contact_id=k.id AND m.campaign_id IS NULL ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS last
    FROM whatsapp_contacts k WHERE k.client_id=? AND k.last_message_at IS NOT NULL) WHERE ?='' OR instr(lower(name),lower(?))>0 OR (?!='' AND instr(phone,?)>0) ORDER BY last_message_at DESC,id LIMIT 100`)
    .bind(clientId, search, search, digits, digits).all<Omit<WhatsAppChat, "last"> & { last: string | null }>()).results;
  return rows.map(row => ({ ...row, last: row.last ? JSON.parse(row.last) : null }));
}

export async function readThread(clientId: string, contactId: string) {
  const db = database();
  const contact = await db.prepare(`SELECT k.id,${contactName} AS name,k.phone,${stoppedAt} AS opted_out_at,k.last_inbound_at,${offersAllowed} AS offers FROM whatsapp_contacts k WHERE k.id=? AND k.client_id=?`)
    .bind(contactId, clientId).first<{ id: string; name: string; phone: string | null; opted_out_at: number | null; last_inbound_at: number | null; offers: number }>();
  if (!contact) throw new HttpError(404, "Chat unavailable.");
  const messages = (await db.prepare(`SELECT id,direction,kind,body,status,error_code,media_id IS NOT NULL AS media,campaign_id IS NOT NULL AS campaign,created_at
    FROM whatsapp_messages WHERE client_id=? AND contact_id=? ORDER BY created_at DESC,id DESC LIMIT 100`).bind(clientId, contactId).all<WhatsAppMessage>()).results;
  return { contact, messages: messages.reverse() };
}
export type WhatsAppThread = Awaited<ReturnType<typeof readThread>>;

export async function markRead(clientId: string, contactId: string) {
  await database().prepare("UPDATE whatsapp_contacts SET read_at=? WHERE id=? AND client_id=?").bind(Date.now(), contactId, clientId).run();
}

// People who can get a first message: a phone number, a recorded opt-in and no opt-out.
export async function findPeople(clientId: string, search = "") {
  const digits = search.replace(/\D/g, "");
  return (await database().prepare(`SELECT l.id,l.name,l.phone,MAX(l.created_at) AS created_at FROM leads l WHERE l.client_id=? AND l.phone!='' AND l.consent_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM leads o WHERE o.client_id=l.client_id AND o.phone=l.phone AND o.opted_out_at IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM whatsapp_contacts k WHERE k.client_id=l.client_id AND k.phone=l.phone AND k.opted_out_at IS NOT NULL)
      AND (?='' OR instr(lower(l.name),lower(?))>0 OR (?!='' AND instr(l.phone,?)>0)) GROUP BY l.phone ORDER BY created_at DESC LIMIT 30`)
    .bind(clientId, search, search, digits, digits).all<{ id: string; name: string; phone: string }>()).results;
}

export async function openChat(clientId: string, leadId: string) {
  const db = database();
  const lead = await db.prepare("SELECT name,phone FROM leads WHERE id=? AND client_id=? AND phone!=''").bind(leadId, clientId).first<{ name: string; phone: string }>();
  if (!lead) throw new HttpError(404, "This contact has no phone number.");
  return (await db.prepare("INSERT INTO whatsapp_contacts(id,client_id,phone,name,created_at) VALUES(?,?,?,?,?) ON CONFLICT(client_id,phone) DO UPDATE SET name=excluded.name RETURNING id")
    .bind(crypto.randomUUID(), clientId, lead.phone, lead.name, Date.now()).first<{ id: string }>())!.id;
}

async function readyAccount(clientId: string) {
  const account = await database().prepare("SELECT status,error_code FROM whatsapp_accounts WHERE client_id=?").bind(clientId).first<{ status: string; error_code: string | null }>();
  if (!account || account.status === "disconnected") throw new HttpError(409, "Connect your WhatsApp number first.");
  if (account.status !== "connected") throw new HttpError(409, "Fix the problem with your WhatsApp number first. Open the Number tab.");
}

async function reserveOffers(clientId: string, needed: number) {
  const shortage = offerShortage(await offerAllowance(clientId), needed);
  if (shortage) throw new HttpError(409, shortage);
}

async function savedTemplate(clientId: string, id: string, values: Record<string, string>) {
  const row = await database().prepare("SELECT id,name,title,language,format,category,body FROM whatsapp_templates WHERE id=? AND client_id=? AND status='APPROVED' AND sendable=1")
    .bind(id, clientId).first<Omit<SavedTemplate, "values"> & { title: string; body: string }>();
  if (!row) throw new HttpError(409, "This template isn’t approved for sending.");
  const filled: Record<string, string> = {};
  for (const name of templateVariables(row.body)) {
    // WhatsApp refuses values that contain line breaks or long gaps.
    filled[name] = name === "name" ? NAME : (values[name] ?? "").replace(/\s+/g, " ").trim();
    if (!filled[name]) throw new HttpError(400, `Fill in ${/^\d+$/.test(name) ? `blank ${name}` : name.replaceAll("_", " ")}.`);
  }
  const template: SavedTemplate = { id: row.id, name: row.name, language: row.language, format: row.format, category: row.category, values: filled };
  return { template, title: row.title, text: fillTemplate(row.body, filled) };
}

export async function sendReply(clientId: string, input: { contact: string; requestId: string; text: string }) {
  await readyAccount(clientId);
  const { contact } = await readThread(clientId, input.contact), now = Date.now();
  if (!contact.last_inbound_at || now - contact.last_inbound_at >= REPLY_WINDOW) throw new HttpError(409, "The 24-hour reply window has closed. Send an approved template instead.");
  if (contact.opted_out_at && contact.opted_out_at >= contact.last_inbound_at) throw new HttpError(409, "They asked you to stop. You can reply if they message you again.");
  return queueOne(clientId, contact.id, `reply:${input.requestId}`, "text", input.text, null, now);
}

export async function sendTemplate(clientId: string, input: { contact: string; requestId: string; template: string; values: Record<string, string> }) {
  await readyAccount(clientId);
  const { contact } = await readThread(clientId, input.contact);
  if (contact.opted_out_at) throw new HttpError(409, "They asked you to stop, so templates are blocked.");
  const { template, text } = await savedTemplate(clientId, input.template, input.values);
  if (template.category === "MARKETING") {
    if (!contact.offers) throw new HttpError(409, "No permission to send offers is recorded for this contact.");
    // A repeated request finds its own message again, so it needs no second place.
    if (!await database().prepare("SELECT id FROM whatsapp_messages WHERE id=? AND client_id=?").bind(`reply:${input.requestId}`, clientId).first()) await reserveOffers(clientId, 1);
  }
  return queueOne(clientId, contact.id, `reply:${input.requestId}`, "template", text.replaceAll(NAME, contact.name), JSON.stringify(template), Date.now());
}

async function queueOne(clientId: string, contactId: string, id: string, kind: "text" | "template", text: string, template: string | null, now: number) {
  const db = database();
  await db.batch([
    db.prepare(`INSERT INTO whatsapp_messages(id,client_id,contact_id,direction,kind,body,template,status,send_at,created_at,updated_at)
      VALUES(?,?,?,'outbound',?,?,?,'queued',?,?,?) ON CONFLICT(id) DO NOTHING`).bind(id, clientId, contactId, kind, text, template, now, now, now),
    db.prepare("UPDATE whatsapp_contacts SET last_message_at=?,read_at=? WHERE id=? AND client_id=?").bind(now, now, contactId, clientId),
  ]);
  await processWhatsApp({ message: id });
  const saved = await db.prepare("SELECT status,error_code FROM whatsapp_messages WHERE id=? AND client_id=? AND contact_id=?").bind(id, clientId, contactId).first<{ status: string; error_code: string | null }>();
  if (!saved) throw new HttpError(409, "This message was already sent to another chat.");
  return saved;
}

export async function startCampaign(clientId: string, userId: string, input: { requestId: string; template: string; audience: string; values: Record<string, string> }) {
  await readyAccount(clientId);
  const { template, title, text } = await savedTemplate(clientId, input.template, input.values);
  if (template.category !== "MARKETING") throw new HttpError(409, "Campaigns need a Marketing template.");
  const db = database(), now = Date.now(), id = input.requestId;
  const people = `SELECT l.phone FROM leads l WHERE ${reachable} AND (?='all' OR l.status=?)`, who = [clientId, input.audience, input.audience];
  if (await db.prepare("SELECT id FROM whatsapp_campaigns WHERE client_id=? AND id=?").bind(clientId, id).first()) return id;
  if (await db.prepare("SELECT id FROM whatsapp_campaigns WHERE client_id=? AND status='sending'").bind(clientId).first()) {
    throw new HttpError(409, "Another campaign is still sending. Wait for it to finish.");
  }
  const { needed } = (await db.prepare(`SELECT COUNT(DISTINCT phone) AS needed FROM (${people})`).bind(...who).first<{ needed: number }>())!;
  if (!needed) throw new HttpError(409, "No contacts in this group agreed to get offers.");
  await reserveOffers(clientId, needed);
  await db.batch([
    db.prepare(`INSERT INTO whatsapp_campaigns(id,client_id,template_id,title,audience,status,created_by,created_at,started_at,updated_at) VALUES(?,?,?,?,?,'sending',?,?,?,?) ON CONFLICT(id) DO NOTHING`)
      .bind(id, clientId, template.id, title, input.audience, userId, now, now, now),
    db.prepare(`INSERT INTO whatsapp_contacts(id,client_id,phone,name,created_at) SELECT lower(hex(randomblob(16))),?,l.phone,l.name,? FROM leads l WHERE l.phone IN (${people}) AND l.client_id=?
      GROUP BY l.phone ON CONFLICT(client_id,phone) DO NOTHING`).bind(clientId, now, ...who, clientId),
    db.prepare(`INSERT INTO whatsapp_messages(id,client_id,contact_id,campaign_id,direction,kind,body,template,status,send_at,created_at,updated_at)
      SELECT 'campaign:'||g.id||':'||k.id,k.client_id,k.id,g.id,'outbound','template',replace(?,?,${contactName}),?,'queued',?,?,?
      FROM whatsapp_contacts k JOIN whatsapp_campaigns g ON g.id=? AND g.client_id=k.client_id AND g.created_at=? WHERE k.client_id=? AND k.phone IN (${people})
      ON CONFLICT(id) DO NOTHING`).bind(text, NAME, JSON.stringify(template), now, now, now, id, now, clientId, ...who),
  ]);
  return id;
}

export async function changeCampaign(clientId: string, id: string, action: "pause" | "resume" | "cancel") {
  const db = database(), now = Date.now();
  if (action === "resume") {
    await readyAccount(clientId);
    const offers = await offerAllowance(clientId);
    if (offers.used >= offers.limit) throw new HttpError(409, offerShortage(offers, 1)!);
  }
  const from = action === "pause" ? "('sending')" : action === "resume" ? "('paused')" : "('sending','paused')";
  const status = action === "pause" ? "paused" : action === "resume" ? "sending" : "cancelled";
  const changed = await db.prepare(`UPDATE whatsapp_campaigns SET status=?,error_code=NULL,started_at=CASE WHEN ?='sending' THEN ? ELSE started_at END,updated_at=? WHERE id=? AND client_id=? AND status IN ${from} RETURNING id`)
    .bind(status, status, now, now, id, clientId).first();
  if (!changed) throw new HttpError(409, "This campaign already changed. Refresh to see it.");
  if (action === "cancel") await db.prepare("UPDATE whatsapp_messages SET status='cancelled',error_code='campaign_cancelled',updated_at=? WHERE campaign_id=? AND client_id=? AND status IN ('queued','retry')").bind(now, id, clientId).run();
}

type Claimed = { id: string; client_id: string; contact_id: string; campaign_id: string | null; kind: string; body: string; template: string | null; attempts: number; created_at: number };
type Recipient = { id: string; name: string; phone: string | null; user_id: string | null; stopped: number; stopped_at: number | null; offers: number; last_inbound_at: number | null };

// Sends a small, claimed batch. Requests, webhooks and the scheduled runner all call it, so a campaign
// keeps moving without a browser tab. A send without a clear answer is never repeated.
// A single message was just sent by someone with access, so it also leaves a locked workspace the studio owner has open.
export async function processWhatsApp({ client, message }: { client?: string; message?: string } = {}, transport: typeof fetch = fetch) {
  const db = database(), now = Date.now(), claim = crypto.randomUUID();
  await db.batch([
    db.prepare("UPDATE whatsapp_messages SET status='needs_review',error_code='send_interrupted',claim_token=NULL,lease_until=NULL,updated_at=? WHERE status='sending' AND lease_until<?").bind(now, now),
    // A campaign that was stuck for a day must not restart by surprise.
    db.prepare(`UPDATE whatsapp_campaigns SET status='paused',error_code='stale',updated_at=? WHERE status='sending' AND started_at<?
      AND EXISTS(SELECT 1 FROM whatsapp_messages m WHERE m.campaign_id=whatsapp_campaigns.id AND m.status IN ('queued','retry'))`).bind(now, now - 24 * HOUR),
    // Starting a campaign checks the monthly limit, so this only matters after an admin lowers it.
    db.prepare(`UPDATE whatsapp_campaigns SET status='paused',error_code='offers',updated_at=? WHERE status='sending'
      AND EXISTS(SELECT 1 FROM whatsapp_messages m WHERE m.campaign_id=whatsapp_campaigns.id AND m.status IN ('queued','retry'))
      AND (SELECT ${offerLimit} FROM clients c WHERE c.id=whatsapp_campaigns.client_id)<=(SELECT COUNT(*) FROM whatsapp_messages m WHERE m.client_id=whatsapp_campaigns.client_id AND ${offerSent})`).bind(now, monthStart(now)),
  ]);
  const claimed = (await db.prepare(`UPDATE whatsapp_messages SET status='sending',claim_token=?,lease_until=?,attempts=attempts+1,send_at=?,updated_at=? WHERE status IN ('queued','retry') AND id IN (
      SELECT m.id FROM whatsapp_messages m JOIN clients c ON c.id=m.client_id JOIN whatsapp_accounts a ON a.client_id=m.client_id LEFT JOIN whatsapp_campaigns g ON g.id=m.campaign_id
      WHERE m.status IN ('queued','retry') AND m.send_at<=? AND c.active=1 AND c.whatsapp_enabled=1 AND a.status='connected' AND a.token IS NOT NULL${message ? "" : ` AND ${workspaceOpenSql("m.client_id", now)}`}
        AND (m.campaign_id IS NULL OR g.status='sending')${client ? " AND m.client_id=?" : ""}${message ? " AND m.id=?" : ""}
      ORDER BY m.campaign_id IS NOT NULL,m.send_at,m.id LIMIT ${BATCH}) RETURNING id,client_id,contact_id,campaign_id,kind,body,template,attempts,created_at`)
    .bind(claim, now + 2 * 60000, now, now, now, ...(client ? [client] : []), ...(message ? [message] : [])).all<Claimed>()).results;
  if (claimed.length) {
    const [recipients, accounts] = await Promise.all([
      db.prepare(`SELECT k.id,${contactName} AS name,k.phone,k.user_id,${stopped} AS stopped,${stoppedAt} AS stopped_at,${offersAllowed} AS offers,k.last_inbound_at FROM whatsapp_contacts k WHERE k.id IN (SELECT value FROM json_each(?))`)
        .bind(JSON.stringify(claimed.map(item => item.contact_id))).all<Recipient>(),
      db.prepare("SELECT client_id,phone_id,token FROM whatsapp_accounts WHERE client_id IN (SELECT value FROM json_each(?))")
        .bind(JSON.stringify([...new Set(claimed.map(item => item.client_id))])).all<{ client_id: string; phone_id: string; token: string }>(),
    ]);
    const people = new Map(recipients.results.map(item => [item.id, item]));
    const senders = new Map<string, { phoneId: string; token: string }>();
    for (const account of accounts.results) {
      try { senders.set(account.client_id, { phoneId: account.phone_id, token: await unseal(account.client_id, account.token) }); }
      catch { await raiseAccountProblem(account.client_id, "token"); }
    }
    await Promise.all(claimed.map(item => deliver(item, claim, people.get(item.contact_id), senders.get(item.client_id), transport)));
  }
  await db.prepare(`UPDATE whatsapp_campaigns SET status='done',updated_at=? WHERE status='sending'
    AND NOT EXISTS(SELECT 1 FROM whatsapp_messages m WHERE m.campaign_id=whatsapp_campaigns.id AND m.status IN ('queued','retry','sending'))`).bind(Date.now()).run();
  return claimed.length;
}

async function deliver(item: Claimed, claim: string, person: Recipient | undefined, sender: { phoneId: string; token: string } | undefined, transport: typeof fetch) {
  const db = database();
  // Meta's delivery report can arrive before our own request finishes, so a later state is kept.
  const finish = async (status: string, code: string | null = null, provider: string | null = null, delay = 0) => {
    await db.prepare(`UPDATE whatsapp_messages SET status=CASE WHEN status='sending' THEN ? ELSE status END,error_code=CASE WHEN status='sending' THEN ? ELSE error_code END,
      provider_id=COALESCE(provider_id,?),send_at=?,claim_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND claim_token=?`).bind(status, code, provider, Date.now() + delay, Date.now(), item.id, claim).run();
  };
  if (!person || (!person.phone && !person.user_id)) return finish("failed", "131026");
  if (!item.campaign_id && Date.now() - item.created_at > HOUR) return finish("failed", "stale");
  const template = item.template ? JSON.parse(item.template) as SavedTemplate : null;
  if (template) {
    if (person.stopped) return finish("cancelled", "opted_out");
    if (template.category === "MARKETING" && !person.offers) return finish("cancelled", "no_permission");
  } else {
    if (person.stopped_at && person.stopped_at >= (person.last_inbound_at ?? 0)) return finish("cancelled", "opted_out");
    if (!person.last_inbound_at || Date.now() - person.last_inbound_at >= REPLY_WINDOW) return finish("failed", "window_closed");
  }
  if (!sender) return finish(item.campaign_id ? "queued" : "failed", item.campaign_id ? null : "token");
  const parameters = Object.entries(template?.values ?? {}).sort(([a], [b]) => Number(a) - Number(b) || 0)
    .map(([name, value]) => ({ type: "text", ...(template?.format === "named" ? { parameter_name: name } : {}), text: value.replaceAll(NAME, person.name).replace(/\s+/g, " ") }));
  try {
    const result = await graph<{ messages?: { id?: string }[] }>(`${sender.phoneId}/messages`, {
      token: sender.token, method: "POST", transport, body: {
        messaging_product: "whatsapp", recipient_type: "individual", ...(person.phone ? { to: person.phone } : { recipient: person.user_id }), biz_opaque_callback_data: item.id,
        ...(template ? { type: "template", template: { name: template.name, language: { code: template.language }, ...(parameters.length ? { components: [{ type: "body", parameters }] } : {}) } }
          : { type: "text", text: { preview_url: true, body: item.body } }),
      },
    });
    const id = result.messages?.[0]?.id;
    if (!id) return finish("needs_review", "unknown");
    await finish("sent", null, id);
    // A person wrote this reply, so it counts as the first human response to the enquiry.
    if (!item.campaign_id) await db.prepare("UPDATE leads SET first_response_at=COALESCE(first_response_at,?),updated_at=? WHERE client_id=? AND phone=? AND first_response_at IS NULL").bind(Date.now(), Date.now(), item.client_id, person.phone ?? "-").run();
  } catch (error) {
    if (!(error instanceof MetaError) || !error.certain) return finish("needs_review", "unknown");
    if (["4", "80007", "130429", "131056", "http_429"].includes(error.code)) return finish(item.attempts < 5 ? "retry" : "failed", item.attempts < 5 ? null : error.code, null, Math.max(60000, Math.min(error.wait, 6 * HOUR)));
    const problem = accountProblem(error.code);
    if (!problem) return finish("failed", error.code);
    if (problem === "template") {
      if (item.campaign_id) await db.prepare("UPDATE whatsapp_campaigns SET status='paused',error_code='template',updated_at=? WHERE id=? AND status='sending'").bind(Date.now(), item.campaign_id).run();
    } else await raiseAccountProblem(item.client_id, error.code);
    // Meta clearly refused this one, so a campaign message can wait for the fix instead of failing.
    await finish(item.campaign_id ? "queued" : "failed", item.campaign_id ? null : error.code);
  }
}
