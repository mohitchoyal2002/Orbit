import { database } from "@/db/connection";
import type { BrandedWorkspace, BrandLogo } from "@/lib/brand";
import { hashValue } from "@/lib/enquiries";
import { HttpError } from "@/lib/operations-access";
import { workflowTemplates } from "@/lib/operations-shared";
import { currencies, type Currency } from "@/lib/subscription";
import { billingSetup, lockOffSql, subscribedSql } from "@/lib/subscription-access";

const DAY = 86400000;
const IST = 19800000;

export type Workspace = BrandedWorkspace & {
  created_at: number;
  tracking_enabled: number;
  whatsapp_enabled: number;
  calling_enabled: number;
  demo: number;
};

export type DashboardData = {
  workspaces: Workspace[];
  archivedWorkspaces: { id: string; name: string; archived_at: number | null }[];
  totals: { workspaces: number; tracking: number; whatsapp: number; calling: number; enquiries: number };
  // Absent until billing is connected. Both revenues are after refunds: `revenue` in rupees, `abroad` in other currencies. `test` means Razorpay test mode.
  subscriptions?: { subscribed: number; revenue: number; abroad: { currency: Currency; amount: number }[]; test: boolean; locked: boolean };
  pageViews: number;
  activeVisitors: number;
  traffic: { date: string; views: number }[];
  activity: { id: string; workspace_name: string; action: string; created_at: number }[];
  generatedAt: number;
};

/** Saves the logo in the same batch as the change it belongs to. An archived workspace is left alone. */
export function saveLogo(client: string, logo: BrandLogo, now: number) {
  return database().prepare(`INSERT INTO workspace_brands(client_id,image,accent,base,highlight,mode,backdrop,updated_at)
    SELECT id,?,?,?,?,?,?,? FROM clients WHERE id=? AND active=1
    ON CONFLICT(client_id) DO UPDATE SET image=excluded.image,accent=excluded.accent,base=excluded.base,highlight=excluded.highlight,mode=excluded.mode,backdrop=excluded.backdrop,updated_at=excluded.updated_at`)
    .bind(logo.image, logo.accent, logo.base, logo.highlight, logo.mode, logo.backdrop, now, client);
}

export async function createWorkspace(data: { requestId: string; name: string; email: string; logo?: BrandLogo }, now = Date.now()) {
  const db = database();
  if (await db.prepare("SELECT id FROM clients WHERE id=?").bind(data.requestId).first()) {
    throw new HttpError(409, "Workspace already created. Refresh the workspace list.");
  }
  const key = `orb_${crypto.randomUUID()}${crypto.randomUUID()}`;
  await db.batch([
    db.prepare("INSERT INTO clients(id,name,intake_key_hash,tracking_enabled,created_at) VALUES(?,?,?,0,?)")
      .bind(data.requestId, data.name, await hashValue(key), now),
    ...(data.logo ? [saveLogo(data.requestId, data.logo, now)] : []),
    db.prepare("INSERT INTO memberships(id,client_id,email,role,created_at) VALUES(?,?,?,'admin',?)")
      .bind(crypto.randomUUID(), data.requestId, data.email.toLowerCase(), now),
    ...workflowTemplates.map(template => db.prepare("INSERT INTO workflows(id,client_id,template) VALUES(?,?,?)")
      .bind(`${data.requestId}:${template.key}`, data.requestId, template.key)),
    db.prepare("INSERT INTO workspace_activity(id,client_id,workspace_name,action,created_at) VALUES(?,?,?,'workspace_created',?)")
      .bind(crypto.randomUUID(), data.requestId, data.name, now),
  ]);
  return { ok: true, clientId: data.requestId, intakeKey: key };
}

export async function workspaceDashboard(selected: string | null, now = Date.now()): Promise<DashboardData> {
  const db = database();
  const today = Math.floor((now + IST) / DAY) * DAY - IST;
  const clientFilter = selected ? "AND c.id=?" : "";
  const scope = selected ? [selected] : [];
  const dates = Array.from({ length: 7 }, (_, index) =>
    new Date(today + IST - (6 - index) * DAY).toISOString().slice(0, 10));
  const billing = billingSetup();
  const visible = `c.active=1 AND v.revoked_at IS NULL ${clientFilter}`;
  const [workspaces, archivedWorkspaces, totals, history, active, activity, subscriptions] = await Promise.all([
    db.prepare(`SELECT c.id,c.name,c.created_at,c.tracking_enabled,c.whatsapp_enabled,COALESCE(s.admin_enabled,0) AS calling_enabled,
      COALESCE(d.is_demo,0) AS demo,b.accent,b.base,b.highlight,b.mode,b.backdrop,b.updated_at AS logo_at FROM clients c LEFT JOIN voice_settings s ON s.client_id=c.id
      LEFT JOIN coaching_settings d ON d.client_id=c.id LEFT JOIN workspace_brands b ON b.client_id=c.id WHERE c.active=1 ORDER BY c.name COLLATE NOCASE,c.id`).all<Workspace>(),
    db.prepare(`SELECT c.id,c.name,COALESCE(c.archived_at,
      (SELECT MAX(a.created_at) FROM workspace_activity a WHERE a.client_id=c.id AND a.action='workspace_archived')) AS archived_at
      FROM clients c WHERE c.active=0 ORDER BY archived_at DESC,c.id`).all<DashboardData["archivedWorkspaces"][number]>(),
    db.prepare(`SELECT COUNT(*) AS workspaces,COUNT(CASE WHEN c.tracking_enabled=1 THEN 1 END) AS tracking,
      COUNT(CASE WHEN c.whatsapp_enabled=1 THEN 1 END) AS whatsapp,
      COUNT(CASE WHEN s.admin_enabled=1 THEN 1 END) AS calling,
      (SELECT COUNT(*) FROM enquiries WHERE status='new') AS enquiries FROM clients c
      LEFT JOIN voice_settings s ON s.client_id=c.id WHERE c.active=1`).first<DashboardData["totals"]>(),
    db.prepare(`SELECT date((e.occurred_at+${IST})/1000,'unixepoch') AS date,COUNT(*) AS views
      FROM widget_events e JOIN widget_sites w ON w.id=e.site_id JOIN widget_visitors v ON v.id=e.visitor_id
      JOIN clients c ON c.id=w.client_id WHERE e.type='page_view' AND e.occurred_at>=? AND e.occurred_at<=?
      AND e.expires_at>? AND ${visible} GROUP BY 1`).bind(today - 6 * DAY, now, now, ...scope)
      .all<{ date: string; views: number }>(),
    db.prepare(`SELECT COUNT(*) AS total FROM widget_visitors v JOIN widget_sites w ON w.id=v.site_id
      JOIN clients c ON c.id=w.client_id WHERE v.last_seen>=? AND w.enabled=1
      AND c.tracking_enabled=1 AND ${visible}`).bind(now - 300000, ...scope).first<{ total: number }>(),
    db.prepare(`SELECT id,workspace_name,action,created_at FROM (
        SELECT id,workspace_name,action,created_at FROM workspace_activity WHERE 1=1 ${selected ? "AND client_id=?" : ""}
        UNION ALL SELECT 'lead:'||l.id,c.name,'lead_received',l.created_at FROM leads l
          JOIN clients c ON c.id=l.client_id WHERE c.active=1 ${clientFilter}
        UNION ALL SELECT 'call:'||a.id,c.name,'call_attempt',a.started_at FROM voice_attempts a
          JOIN clients c ON c.id=a.client_id WHERE c.active=1 ${clientFilter}
        ${!selected ? "UNION ALL SELECT 'enquiry:'||id,'Website','enquiry_received',created_at FROM enquiries" : ""}
      ) ORDER BY created_at DESC,id DESC LIMIT 20`).bind(...scope, ...scope, ...scope).all<DashboardData["activity"][number]>(),
    billing.ready ? db.prepare(`SELECT (SELECT COUNT(*) FROM clients c LEFT JOIN coaching_settings d ON d.client_id=c.id
      WHERE c.active=1 AND COALESCE(d.is_demo,0)=0 AND ${subscribedSql("c.id", now)}) AS subscribed,
      (SELECT json_group_object(currency,total) FROM (SELECT s.currency,SUM(p.amount-p.refunded) AS total FROM subscription_payments p
        JOIN subscriptions s ON s.id=p.subscription_id WHERE p.live=? GROUP BY s.currency)) AS revenue,NOT ${lockOffSql} AS locked`).bind(+billing.live)
      .first<{ subscribed: number; revenue: string; locked: number }>() : null,
  ]);
  const chart = dates.map(date => ({ date, views: history.results.find(row => row.date === date)?.views ?? 0 }));
  const { INR = 0, ...abroad } = JSON.parse(subscriptions?.revenue || "{}") as Partial<Record<Currency, number>>;
  return {
    workspaces: workspaces.results,
    archivedWorkspaces: archivedWorkspaces.results,
    totals: totals ?? { workspaces: 0, tracking: 0, whatsapp: 0, calling: 0, enquiries: 0 },
    subscriptions: subscriptions ? { subscribed: subscriptions.subscribed, revenue: INR / 100, abroad: currencies.flatMap(currency => currency !== "INR" && abroad[currency] ? [{ currency, amount: abroad[currency] / 100 }] : []), test: !billing.live, locked: !!subscriptions.locked } : undefined,
    pageViews: chart[6].views,
    activeVisitors: active?.total ?? 0,
    traffic: chart,
    activity: activity.results,
    generatedAt: now,
  };
}
