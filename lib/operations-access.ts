import { getUser } from "@/app/auth";
import { database } from "@/db/connection";
import { isStudioOwnerEmail } from "@/lib/admin";
import { requestOriginAllowed, readBoundedJson } from "@/lib/enquiries";
import type { z } from "zod";
import { headers } from "next/headers";
import { COUNTRY_HEADER, SITE_HOST_HEADER } from "./site-domains";
import type { BrandedWorkspace } from "./brand";
import { currencyFor, type Currency } from "./subscription";
import { subscribedSql, workspaceCurrencySql, workspaceLocked, workspaceOpenSql } from "./subscription-access";

export const workspaceRoles = ["admin", "operator", "viewer"] as const;
export type WorkspaceRole = typeof workspaceRoles[number] | "owner";

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const reply = (body: unknown, status = 200) => Response.json(body, {status, headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});
export async function endpoint(fn: () => Promise<Response>) {
  try { return await fn(); } catch (err) {
    if (err instanceof HttpError) return reply({error:err.message},err.status);
    console.error("Orbit operations request failed");
    return reply({error:"This workspace is temporarily unavailable. Please try again."},503);
  }
}
export async function identity() {
  const user = await getUser();
  if (!user?.id || !user.email) throw new HttpError(401,"Sign in to OrbitFlow to continue.");
  const owner = isStudioOwnerEmail(user.email);
  if ((await headers()).get(SITE_HOST_HEADER) === "admin.orbitflow.work" && !owner) {
    throw new HttpError(403,"Administration is private. Open app.orbitflow.work for your client workspace.");
  }
  return {...user,id:user.id,email:user.email.toLowerCase(),owner};
}
export async function ownerAccess() {
  const user = await identity();
  if (!user.owner) throw new HttpError(403,"Only the studio owner can change this setting.");
  return user;
}
export type ActiveWorkspace = BrandedWorkspace & {
  active: number;
  tracking_enabled: number;
  whatsapp_enabled: number;
  calling_enabled: number;
  subscribed: number;
  // Prices are shown in this currency.
  currency: Currency;
  // Only client members are locked out. The studio owner can always open a workspace.
  locked: number;
};

export const visitorCurrency = async () => currencyFor((await headers()).get(COUNTRY_HEADER));

export async function listActiveWorkspaces(user: { id: string | null; email: string }) {
  const db = database();
  const owner = isStudioOwnerEmail(user.email);
  const fields = `c.id,c.name,c.active,c.tracking_enabled,c.whatsapp_enabled,COALESCE(v.admin_enabled,0) AS calling_enabled,
    b.accent,b.base,b.highlight,b.mode,b.backdrop,b.updated_at AS logo_at,${subscribedSql("c.id")} AS subscribed,${workspaceCurrencySql("c.id")} AS currency,${owner ? "0" : `NOT ${workspaceOpenSql("c.id")}`} AS locked`;
  const source = "clients c LEFT JOIN voice_settings v ON v.client_id=c.id LEFT JOIN workspace_brands b ON b.client_id=c.id";
  const query = owner
    ? db.prepare(`SELECT ${fields} FROM ${source}
        WHERE c.active=1 ORDER BY c.created_at DESC,c.id LIMIT 200`)
    : db.prepare(`SELECT ${fields} FROM ${source}
        WHERE c.active=1 AND EXISTS(SELECT 1 FROM memberships m WHERE m.client_id=c.id AND m.active=1
          AND (m.user_id=? OR (m.user_id IS NULL AND m.email=?))) ORDER BY c.name,c.id LIMIT 200`)
      .bind(user.id,user.email.toLowerCase());
  const { results } = await query.all<Omit<ActiveWorkspace, "currency"> & { currency: Currency | null }>(), currency = await visitorCurrency();
  return results.map((item): ActiveWorkspace => ({ ...item, currency: item.currency ?? currency }));
}

export async function clientAccess(clientId: string, permission: "read" | "operate" | "admin" = "read", allowLocked = false) {
  const user = await identity();
  if (!/^[0-9a-f-]{36}$/.test(clientId)) throw new HttpError(400,"Select a workspace.");
  const client = await database().prepare("SELECT id, name, active FROM clients WHERE id = ?").bind(clientId).first<{id:string;name:string;active:number}>();
  if (!client || !client.active) throw new HttpError(404,"Workspace unavailable.");
  if (user.owner) return {user,client,role:"owner" as WorkspaceRole};
  // The email invitation can be claimed once. Later access requires the same stable Site user ID.
  await database().prepare("UPDATE memberships SET user_id = ? WHERE client_id = ? AND email = ? AND user_id IS NULL AND active = 1").bind(user.id,clientId,user.email).run();
  const member = await database().prepare("SELECT id,role FROM memberships WHERE client_id = ? AND user_id = ? AND active = 1").bind(clientId,user.id).first<{id:string;role:WorkspaceRole}>();
  if (!member) throw new HttpError(403,"You do not have access to this workspace.");
  if(permission==="admin"&&member.role!=="admin")throw new HttpError(403,"A workspace admin must perform this action.");
  if(permission==="operate"&&!["admin","operator"].includes(member.role))throw new HttpError(403,"This role has read-only access.");
  if(!allowLocked&&await workspaceLocked(clientId))throw new HttpError(402,"Subscribe to open this workspace.");
  return {user,client,role:member.role};
}
export async function body<T extends z.ZodTypeAny>(request: Request, schema: T, limit=16000): Promise<z.output<T>> {
  if (!requestOriginAllowed(request)) throw new HttpError(403,"Please use the OrbitFlow workspace.");
  let raw: unknown;
  try { raw = await readBoundedJson(request,limit); } catch { throw new HttpError(400,"Invalid request body."); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400,parsed.error.issues[0]?.message || "Check the required fields.");
  return parsed.data;
}
export function monthBounds(month: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400,"Use a month in YYYY-MM format.");
  const [y,m]=month.split("-").map(Number);
  return {start:Date.UTC(y,m-1,1),end:Date.UTC(y,m,1)};
}
