import { z } from "zod";
import { database } from "@/db/connection";
import { body, endpoint, HttpError, identity, ownerAccess, reply } from "@/lib/operations-access";
import { defaultSupportMessage, notifySupportOwner, type SupportRequest } from "@/lib/support";

const request = z.object({ id: z.string().uuid(), message: z.string().trim().max(2000).default("") }).strict();
const manage = z.object({ id: z.string().uuid(), action: z.enum(["resolve", "reopen", "retryEmail"]) }).strict();
const fields = "id,email,message,created_at,resolved_at,email_status,email_attempt_at";

export const POST = (http: Request) => endpoint(async () => {
  const user = await identity();
  const { id, message } = await body(http, request, 8500);
  const db = database();
  const now = Date.now();
  // Bound submissions per signed-in account. Replays use the original request.
  const inserted = await db.prepare(`INSERT INTO support_requests(id,user_id,email,message,created_at)
    SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM support_requests WHERE user_id=? AND created_at>=?)<3
    ON CONFLICT(id) DO NOTHING RETURNING id`).bind(id, user.id, user.email, message || defaultSupportMessage, now, user.id, now - 3600000).first();
  if (inserted) {
    await notifySupportOwner(id);
  } else {
    const previous = await db.prepare("SELECT user_id,message,email_status FROM support_requests WHERE id=?")
      .bind(id).first<{ user_id: string; message: string; email_status: string }>();
    if (!previous) throw new HttpError(429, "Please wait before sending another support request.");
    if (previous.user_id !== user.id || previous.message !== (message || defaultSupportMessage)) {
      throw new HttpError(409, "This request was already submitted. Start a new request to change it.");
    }
    if (previous.email_status === "pending") await notifySupportOwner(id);
  }
  return reply({ ok: true, id }, inserted ? 201 : 200);
});

export const GET = (http: Request) => endpoint(async () => {
  await ownerAccess();
  const page = Number(new URL(http.url).searchParams.get("page") || 0);
  if (!Number.isInteger(page) || page < 0 || page > 10000) throw new HttpError(400, "Invalid support page.");
  const db = database();
  const [requests, count] = await Promise.all([
    db.prepare(`SELECT ${fields} FROM support_requests ORDER BY (resolved_at IS NOT NULL),created_at DESC,id DESC LIMIT 51 OFFSET ?`)
      .bind(page * 50).all<SupportRequest>(),
    db.prepare("SELECT COUNT(*) AS total FROM support_requests WHERE resolved_at IS NULL").first<{ total: number }>(),
  ]);
  return reply({ requests: requests.results.slice(0,50), hasMore: requests.results.length>50, open: count?.total ?? 0 });
});

export const PATCH = (http: Request) => endpoint(async () => {
  await ownerAccess();
  const { id, action } = await body(http, manage);
  const db = database();
  if (action === "retryEmail") {
    if (!await db.prepare("SELECT id FROM support_requests WHERE id=?").bind(id).first()) throw new HttpError(404, "Support request unavailable.");
    await notifySupportOwner(id);
  } else {
    const updated = await db.prepare("UPDATE support_requests SET resolved_at=? WHERE id=? RETURNING id")
      .bind(action === "resolve" ? Date.now() : null,id).first();
    if (!updated) throw new HttpError(404, "Support request unavailable.");
  }
  return reply({ ok:true });
});
