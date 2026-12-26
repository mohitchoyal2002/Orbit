import { z } from "zod";
import { database } from "@/db/connection";
import { LOGO_LIMIT } from "@/lib/brand";
import { backdrop, colour, logoImage } from "@/lib/brand-theme";
import { body, endpoint, HttpError, ownerAccess, reply } from "@/lib/operations-access";
import { OFFERS_PER_MONTH } from "@/lib/subscription";
import { createWorkspace, saveLogo, workspaceDashboard } from "@/lib/workspaces";
import { isDemoClient } from "@/lib/voice";

const uuid = z.string().uuid();
const name = z.string().trim().min(2).max(160);
const logo = z.object({ image: logoImage, accent: colour, base: colour, highlight: colour, mode: z.enum(["dark", "light"]), backdrop }).strict();
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), requestId: uuid, name, email: z.string().trim().email().max(254), logo: logo.optional() }).strict(),
  z.object({ action: z.literal("rename"), client: uuid, name, logo: logo.nullable().optional() }).strict(),
  z.object({ action: z.literal("archive"), client: uuid, name }).strict(),
  z.object({ action: z.literal("restore"), client: uuid }).strict(),
  z.object({ action: z.literal("feature"), client: uuid, feature: z.enum(["tracking", "whatsapp", "calling"]), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("offerLimit"), client: uuid, limit: z.number().int("Enter a whole number.").min(1, "Enter 1 or more.").max(100000, "Enter 100,000 or less.") }).strict(),
  z.object({ action: z.literal("subscriptionLock"), enabled: z.boolean() }).strict(),
]);

export const GET = (request: Request) => endpoint(async () => {
  await ownerAccess();
  const selected = new URL(request.url).searchParams.get("client");
  if (selected && !uuid.safeParse(selected).success) throw new HttpError(400, "Select a workspace.");
  return reply(await workspaceDashboard(selected));
});

export const POST = (request: Request) => endpoint(async () => {
  const owner = await ownerAccess();
  const data = await body(request, actions, LOGO_LIMIT + 4000);
  const db = database();
  const now = Date.now();
  if (data.action === "create") return reply(await createWorkspace(data, now), 201);
  if (data.action === "subscriptionLock") {
    await db.batch([
      db.prepare(`INSERT INTO platform_settings(key,value,updated_at,updated_by) VALUES('subscription_lock',?,?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at,updated_by=excluded.updated_by WHERE value!=excluded.value RETURNING key`)
        .bind(data.enabled ? "on" : "off", now, owner.id),
      db.prepare(`INSERT INTO workspace_activity(id,client_id,workspace_name,action,created_at) SELECT ?,'all','All workspaces',?,? WHERE changes()=1`)
        .bind(crypto.randomUUID(), data.enabled ? "subscription_lock_on" : "subscription_lock_off", now),
    ]);
    return reply({ ok: true });
  }
  if (data.action === "restore") {
    const [restored] = await db.batch([
      db.prepare("UPDATE clients SET active=1,archived_at=NULL WHERE id=? AND active=0 RETURNING id").bind(data.client),
      db.prepare(`INSERT INTO workspace_activity(id,client_id,workspace_name,action,created_at)
        SELECT ?,id,name,'workspace_restored',? FROM clients WHERE id=? AND changes()=1`)
        .bind(crypto.randomUUID(), now, data.client),
    ]);
    if (!restored.results.length) throw new HttpError(409, "This workspace is no longer archived. Refresh the dashboard.");
    return reply({ ok: true });
  }

  const client = await db.prepare("SELECT name FROM clients WHERE id=? AND active=1")
    .bind(data.client).first<{ name: string }>();
  if (!client) throw new HttpError(404, "Workspace unavailable.");

  const workspace = data.action === "rename" ? data.name : client.name;
  const action = data.action === "feature" ? `${data.feature}_${data.enabled ? "enabled" : "disabled"}`
    : data.action === "rename" ? data.logo === undefined || data.name !== client.name ? "workspace_renamed" : data.logo ? "logo_updated" : "logo_removed" : data.action === "offerLimit" ? "whatsapp_offers_changed" : "workspace_archived";
  const log = (actualName: string) => db.prepare(`INSERT INTO workspace_activity(id,client_id,workspace_name,action,created_at)
    SELECT ?,?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM clients WHERE id=?)`)
    .bind(crypto.randomUUID(), data.client, actualName, action, now, data.client);

  if (data.action === "rename") {
    const [edit] = await db.batch([
      db.prepare("UPDATE clients SET name=? WHERE id=? AND active=1 RETURNING id").bind(workspace, data.client),
      log(workspace),
      ...(data.logo ? [saveLogo(data.client, data.logo, now)] : []),
      ...(data.logo === null ? [db.prepare("DELETE FROM workspace_brands WHERE client_id=?").bind(data.client)] : []),
    ]);
    if (!edit.results.length) throw new HttpError(409, "Workspace was removed. Refresh the dashboard.");
  } else if (data.action === "offerLimit") {
    const [edit] = await db.batch([
      db.prepare("UPDATE clients SET whatsapp_offer_limit=? WHERE id=? AND active=1 RETURNING id").bind(data.limit === OFFERS_PER_MONTH ? null : data.limit, data.client),
      log(workspace),
    ]);
    if (!edit.results.length) throw new HttpError(409, "Workspace was removed. Refresh the dashboard.");
  } else if (data.action === "archive") {
    const [edit] = await db.batch([
      db.prepare("UPDATE clients SET active=0,archived_at=? WHERE id=? AND active=1 AND name=? RETURNING id").bind(now, data.client, data.name),
      log(workspace),
      db.prepare(`UPDATE voice_calls SET status='cancelled',error_code='workspace_archived',updated_at=?
        WHERE client_id=? AND status IN ('queued','blocked') AND EXISTS(SELECT 1 FROM clients WHERE id=? AND active=0)`)
        .bind(now, data.client, data.client),
      db.prepare(`UPDATE voice_settings SET client_enabled=0,revision=revision+1,updated_at=?,updated_by=?
        WHERE client_id=? AND client_enabled=1 AND EXISTS(SELECT 1 FROM clients WHERE id=? AND active=0)`)
        .bind(now, owner.id, data.client, data.client),
      db.prepare(`UPDATE workflow_jobs SET status='blocked',error_code='workspace_archived',updated_at=?
        WHERE client_id=? AND status IN ('pending','retry') AND EXISTS(SELECT 1 FROM clients WHERE id=? AND active=0)`)
        .bind(now, data.client, data.client),
    ]);
    if (!edit.results.length) throw new HttpError(409, "Workspace changed. Check the name and try again.");
  } else if (data.feature !== "calling") {
    const column = data.feature === "whatsapp" ? "whatsapp_enabled" : "tracking_enabled";
    const [edit] = await db.batch([
      db.prepare(`UPDATE clients SET ${column}=? WHERE id=? AND active=1 RETURNING id`)
        .bind(+data.enabled, data.client),
      log(workspace),
    ]);
    if (!edit.results.length) throw new HttpError(409, "Workspace was removed. Refresh the dashboard.");
  } else {
    if (data.enabled && await isDemoClient(data.client)) throw new HttpError(409, "Select a real client workspace for live calls.");
    const [edit] = await db.batch([
      db.prepare(`INSERT INTO voice_settings(client_id,admin_enabled,test_mode,updated_at,updated_by)
        SELECT id,?,0,?,? FROM clients WHERE id=? AND active=1
        ON CONFLICT(client_id) DO UPDATE SET admin_enabled=excluded.admin_enabled,
        client_enabled=CASE WHEN excluded.admin_enabled=0 OR voice_settings.test_mode=1 THEN 0 ELSE voice_settings.client_enabled END,
        test_mode=0,revision=voice_settings.revision+1,updated_at=excluded.updated_at,updated_by=excluded.updated_by RETURNING client_id`)
        .bind(+data.enabled, now, owner.id, data.client),
      log(workspace),
      ...(data.enabled ? [] : [db.prepare(`UPDATE voice_calls SET status='cancelled',error_code='calling_paused',updated_at=?
        WHERE client_id=? AND status IN('queued','blocked')`).bind(now, data.client)]),
    ]);
    if (!edit.results.length) throw new HttpError(409, "Workspace was removed. Refresh the dashboard.");
  }
  return reply({ ok: true });
});
