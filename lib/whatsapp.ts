import { database } from "@/db/connection";
import { OFFERS_PER_MONTH } from "@/lib/subscription";
import { metaSetup } from "@/lib/whatsapp-meta";
import { INDIA_RATES, type OfferAllowance, type WhatsAppCampaign, type WhatsAppConnection, type WhatsAppTemplate } from "@/lib/whatsapp-shared";
import { WHATSAPP_UPDATES_NOTICE } from "@/lib/widget-shared";

const IST = 19800000;

export type WhatsAppTotals = { sent: number; month: number; waiting: number; attention: number };
export type WorkspaceWhatsApp = {
  setup: { ready: boolean; missing: string[]; appId: string; configId: string; version: string };
  connection: WhatsAppConnection | null;
  totals: WhatsAppTotals;
  offers: OfferAllowance;
  audience: { total: number; statuses: { status: string; contacts: number; plusOne: number }[]; optedOut: number; updatesOnly: number; plusOne: number };
  unread: number;
  templates: WhatsAppTemplate[];
  campaigns: WhatsAppCampaign[];
};
export type WhatsAppOverview = {
  setup: { ready: boolean; missing: string[] };
  totals: WhatsAppTotals & { cost: number };
  workspaces: (WhatsAppTotals & { id: string; name: string; active: number; offers: number; offer_limit: number; cost: number; unpriced: number; last_sent: number | null; number: string | null; connection: WhatsAppConnection["status"] | null })[];
};

// Follow-up templates, admissions messages and workspace messages are stored separately. "Sent" means
// WhatsApp accepted the message. Messages typed in the WhatsApp Business app are left out. Simulated,
// cancelled and demo workspace messages never left OrbitFlow, so they are not counted.
const messages = `messages AS (
  SELECT 'job:'||id AS id,client_id,COALESCE(finished_at,created_at) AS at,
    CASE WHEN status='succeeded' THEN 'sent' WHEN status='needs_review' THEN 'review'
      WHEN status IN ('failed','blocked') THEN 'failed' ELSE 'waiting' END AS state
    FROM workflow_jobs WHERE action='whatsapp.template'
  UNION ALL SELECT 'chat:'||m.id,m.client_id,m.send_at,
    CASE WHEN m.status IN ('accepted','delivered','read') THEN 'sent' WHEN m.status='needs_review' THEN 'review'
      WHEN m.status IN ('failed','blocked') THEN 'failed' ELSE 'waiting' END
    FROM coaching_messages m WHERE m.direction='outbound' AND m.status NOT IN ('simulated','cancelled')
      AND NOT EXISTS(SELECT 1 FROM coaching_settings s WHERE s.client_id=m.client_id AND s.is_demo=1)
  UNION ALL SELECT 'whatsapp:'||id,client_id,created_at,
    CASE WHEN status IN ('sent','delivered','read') THEN 'sent' WHEN status='needs_review' THEN 'review'
      WHEN status='failed' THEN 'failed' ELSE 'waiting' END
    FROM whatsapp_messages WHERE direction='outbound' AND status!='cancelled')`;
const counts = `COUNT(CASE WHEN m.state='sent' THEN 1 END) AS sent,
  COUNT(CASE WHEN m.state='sent' AND m.at>=? THEN 1 END) AS month,
  COUNT(CASE WHEN m.state='waiting' THEN 1 END) AS waiting,
  COUNT(CASE WHEN m.state IN ('failed','review') THEN 1 END) AS attention`;
// WhatsApp does not deliver offers to phones in the United States. Canada shares the +1, so these people are counted and not left out.
const plusOne = "l.phone LIKE '+1%'";
// People who only agreed to updates did not agree to offers, so marketing leaves them out.
const updatesOnly = `instr(l.consent_evidence,'${WHATSAPP_UPDATES_NOTICE.replaceAll("'", "''")}')>0`;
// A number that opted out on any lead or in a chat is left out, even if another lead has the same number.
const notStopped = `NOT EXISTS(SELECT 1 FROM leads o WHERE o.client_id=l.client_id AND o.phone=l.phone AND o.opted_out_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM whatsapp_contacts w WHERE w.client_id=l.client_id AND w.phone=l.phone AND w.opted_out_at IS NOT NULL)`;
export const reachable = `l.client_id=? AND l.phone!='' AND l.consent_at IS NOT NULL AND NOT ${updatesOnly} AND ${notStopped}`;
// For a row of whatsapp_contacts named k.
export const offersAllowed = `EXISTS(SELECT 1 FROM leads l WHERE l.client_id=k.client_id AND l.phone=k.phone AND l.consent_at IS NOT NULL AND NOT ${updatesOnly})`;

// An offer is any marketing template sent from OrbitFlow. One that failed or was cancelled is not counted.
const offer = "m.direction='outbound' AND json_extract(m.template,'$.category')='MARKETING'";
export const offerSent = `${offer} AND m.status IN ('sending','sent','delivered','read','needs_review') AND m.send_at>=?`;
export const offerLimit = `COALESCE(c.whatsapp_offer_limit,${OFFERS_PER_MONTH})`;

// Meta reports the charge with each delivery. It is only priced here for people in India.
const inIndia = "(k.phone LIKE '+91%' OR (k.phone IS NULL AND k.user_id LIKE 'IN.%'))";
const priced = `${inIndia} AND m.charge IN (${Object.keys(INDIA_RATES).map(key => `'${key}'`).join()})`;
const usage = `usage AS (SELECT m.client_id,COUNT(CASE WHEN ${offerSent} THEN 1 END) AS offers,
  SUM(CASE WHEN m.status IN ('delivered','read') AND ${priced} THEN CASE m.charge ${Object.entries(INDIA_RATES).map(([key, rate]) => `WHEN '${key}' THEN ${rate}`).join(" ")} END ELSE 0 END) AS cost,
  COUNT(CASE WHEN m.status IN ('delivered','read') AND m.charge!='free' AND NOT (${priced}) THEN 1 END) AS unpriced
  FROM whatsapp_messages m JOIN whatsapp_contacts k ON k.id=m.contact_id WHERE m.direction='outbound' AND m.send_at>=? GROUP BY m.client_id)`;

export function monthStart(now: number, ahead = 0) {
  const day = new Date(now + IST);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + ahead, 1) - IST;
}

// Queued offers hold their place, so two campaigns cannot both use the last ones.
export async function offerAllowance(clientId: string, now = Date.now()): Promise<OfferAllowance> {
  const row = await database().prepare(`SELECT ${offerLimit} AS "limit",(SELECT COUNT(*) FROM whatsapp_messages m WHERE m.client_id=c.id AND ${offerSent}) AS used,
    (SELECT COUNT(*) FROM whatsapp_messages m WHERE m.client_id=c.id AND ${offer} AND m.status IN ('queued','retry')) AS waiting FROM clients c WHERE c.id=?`)
    .bind(monthStart(now), clientId).first<Omit<OfferAllowance, "resetsAt">>();
  return { limit: row?.limit ?? 0, used: row?.used ?? 0, waiting: row?.waiting ?? 0, resetsAt: monthStart(now, 1) };
}

export async function workspaceWhatsApp(clientId: string, now = Date.now()): Promise<WorkspaceWhatsApp> {
  const db = database();
  const [totals, statuses, contacts, connection, templates, campaigns, reasons, offers] = await Promise.all([
    db.prepare(`WITH ${messages} SELECT ${counts} FROM messages m WHERE m.client_id=?`).bind(monthStart(now), clientId).first<WhatsAppTotals>(),
    db.prepare(`SELECT l.status,COUNT(DISTINCT l.phone) AS contacts,COUNT(DISTINCT CASE WHEN ${plusOne} THEN l.phone END) AS plusOne FROM leads l WHERE ${reachable} GROUP BY l.status`)
      .bind(clientId).all<{ status: string; contacts: number; plusOne: number }>(),
    db.prepare(`SELECT (SELECT COUNT(DISTINCT l.phone) FROM leads l WHERE ${reachable}) AS total,
      (SELECT COUNT(*) FROM (SELECT phone FROM leads WHERE client_id=? AND phone!='' AND opted_out_at IS NOT NULL
        UNION SELECT COALESCE(phone,id) FROM whatsapp_contacts WHERE client_id=? AND opted_out_at IS NOT NULL)) AS opted_out,
      (SELECT COUNT(DISTINCT l.phone) FROM leads l WHERE l.client_id=? AND l.phone!='' AND l.consent_at IS NOT NULL AND ${updatesOnly} AND ${notStopped}
        AND NOT EXISTS(SELECT 1 FROM leads a WHERE a.client_id=l.client_id AND a.phone=l.phone AND a.consent_at IS NOT NULL AND NOT ${updatesOnly.replace("l.", "a.")})) AS updates_only,
      (SELECT COUNT(DISTINCT k.id) FROM whatsapp_contacts k JOIN whatsapp_messages m ON m.client_id=k.client_id AND m.contact_id=k.id AND m.direction='inbound'
        AND m.updated_at>COALESCE(k.read_at,0) WHERE k.client_id=?) AS unread,
      (SELECT COUNT(DISTINCT l.phone) FROM leads l WHERE ${reachable} AND ${plusOne}) AS plus_one`)
      .bind(clientId, clientId, clientId, clientId, clientId, clientId).first<{ total: number; opted_out: number; updates_only: number; unread: number; plus_one: number }>(),
    db.prepare("SELECT status,error_code,display_phone,verified_name,quality,limit_tier,on_app,token_expires_at,connected_at FROM whatsapp_accounts WHERE client_id=?").bind(clientId).first<WhatsAppConnection>(),
    db.prepare(`SELECT id,title,language,category,status,reason,sendable,header,body,footer,buttons,updated_at FROM whatsapp_templates
      WHERE client_id=? AND status NOT IN ('DELETED','PENDING_DELETION','ARCHIVED') ORDER BY created_at DESC,title LIMIT 500`).bind(clientId).all<Omit<WhatsAppTemplate, "buttons"> & { buttons: string }>(),
    db.prepare(`SELECT g.id,g.title,g.audience,g.status,g.error_code,g.created_at,COUNT(m.id) AS total,
      COUNT(CASE WHEN m.status IN ('sent','delivered','read') THEN 1 END) AS sent,COUNT(CASE WHEN m.status IN ('delivered','read') THEN 1 END) AS delivered,
      COUNT(CASE WHEN m.status='read' THEN 1 END) AS read,COUNT(CASE WHEN m.status='failed' THEN 1 END) AS failed,
      COUNT(CASE WHEN m.status='needs_review' THEN 1 END) AS review,COUNT(CASE WHEN m.status IN ('queued','retry','sending') THEN 1 END) AS waiting
      FROM whatsapp_campaigns g LEFT JOIN whatsapp_messages m ON m.campaign_id=g.id WHERE g.client_id=? GROUP BY g.id ORDER BY g.created_at DESC LIMIT 30`).bind(clientId).all<Omit<WhatsAppCampaign, "reasons">>(),
    db.prepare(`SELECT m.campaign_id,COALESCE(m.error_code,'') AS code,COUNT(*) AS count FROM whatsapp_messages m WHERE m.status='failed'
      AND m.campaign_id IN (SELECT id FROM whatsapp_campaigns WHERE client_id=? ORDER BY created_at DESC LIMIT 30) GROUP BY m.campaign_id,m.error_code ORDER BY count DESC`).bind(clientId).all<{ campaign_id: string; code: string; count: number }>(),
    offerAllowance(clientId, now),
  ]);
  return {
    setup: metaSetup(),
    connection,
    totals: totals ?? { sent: 0, month: 0, waiting: 0, attention: 0 },
    offers,
    audience: { total: contacts?.total ?? 0, statuses: statuses.results, optedOut: contacts?.opted_out ?? 0, updatesOnly: contacts?.updates_only ?? 0, plusOne: contacts?.plus_one ?? 0 },
    unread: contacts?.unread ?? 0,
    templates: templates.results.map(row => ({ ...row, buttons: JSON.parse(row.buttons) })),
    campaigns: campaigns.results.map(row => ({ ...row, reasons: reasons.results.filter(item => item.campaign_id === row.id).map(({ code, count }) => ({ code, count })) })),
  };
}

export async function whatsAppOverview(now = Date.now()): Promise<WhatsAppOverview> {
  const month = monthStart(now);
  const rows = (await database().prepare(`WITH ${messages},${usage} SELECT c.id,c.name,c.active,${offerLimit} AS offer_limit,COALESCE(u.offers,0) AS offers,COALESCE(u.cost,0) AS cost,COALESCE(u.unpriced,0) AS unpriced,a.status AS connection,CASE WHEN a.phone_id IS NOT NULL THEN a.display_phone END AS number,${counts},
    MAX(CASE WHEN m.state='sent' THEN m.at END) AS last_sent
    FROM clients c LEFT JOIN whatsapp_accounts a ON a.client_id=c.id LEFT JOIN usage u ON u.client_id=c.id LEFT JOIN messages m ON m.client_id=c.id GROUP BY c.id HAVING c.active=1 OR COUNT(m.id)>0
    ORDER BY sent DESC,c.name COLLATE NOCASE,c.id`).bind(month, month, month).all<WhatsAppOverview["workspaces"][number]>()).results;
  const sum = (key: keyof WhatsAppTotals | "cost") => rows.reduce((total, row) => total + row[key], 0);
  const { ready, missing } = metaSetup();
  return { setup: { ready, missing }, totals: { sent: sum("sent"), month: sum("month"), waiting: sum("waiting"), attention: sum("attention"), cost: sum("cost") }, workspaces: rows };
}
