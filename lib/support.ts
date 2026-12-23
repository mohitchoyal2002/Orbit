import { database, runtimeConfig } from "@/db/connection";

export const supportEmailStates = ["pending", "sending", "sent", "failed", "unconfigured", "needs_review"] as const;

export type SupportRequest = {
  id: string;
  email: string;
  message: string;
  created_at: number;
  resolved_at: number | null;
  email_status: typeof supportEmailStates[number];
  email_attempt_at: number | null;
};

export const defaultSupportMessage = "I signed in to OrbitFlow and don’t have an active workspace. Please help me get onboarded or regain access.";

export async function notifySupportOwner(id: string, transport?: typeof fetch, now = Date.now()) {
  const db = database();
  const { ORBIT_ADMIN_EMAIL: to, ORBIT_EMAIL_FROM: from, ORBIT_RESEND_KEY: key } = runtimeConfig();
  if (!to || !from || !key) {
    await db.prepare("UPDATE support_requests SET email_status='unconfigured' WHERE id=? AND email_status IN ('pending','unconfigured')")
      .bind(id).run();
    return;
  }

  // Keep retries inside Resend’s idempotency window, including after a timeout.
  const retryCutoff = now - 23 * 3600000;
  await db.prepare(`UPDATE support_requests SET email_status='needs_review'
    WHERE id=? AND email_status IN ('failed','sending') AND email_first_attempt_at<=?`)
    .bind(id, retryCutoff).run();
  const claimed = await db.prepare(`UPDATE support_requests SET email_status='sending',email_attempt_at=?,
    email_first_attempt_at=COALESCE(email_first_attempt_at,?) WHERE id=?
      AND (email_status IN ('pending','unconfigured','failed') OR (email_status='sending' AND email_attempt_at<=?))
      AND (email_first_attempt_at IS NULL OR email_first_attempt_at>?)
    RETURNING email,message`).bind(now, now, id, now - 30000, retryCutoff)
    .first<{ email: string; message: string }>();
  if (!claimed) return;

  let providerId: string | null = null;
  try {
    const send: typeof fetch = transport ?? ((input, init) => fetch(input, init));
    const response = await send("https://api.resend.com/emails", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(7500),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `support-request/${id}`,
      },
      body: JSON.stringify({
        from, to: [to], reply_to: claimed.email,
        subject: "OrbitFlow workspace support request",
        text: `Signed-in email: ${claimed.email}\nReference: ${id}\n\n${claimed.message}\n\nReview this request under Help & Support in the OrbitFlow admin dashboard.`,
      }),
    });
    if (response.ok) {
      const receipt = await response.json() as { id?: unknown };
      if (typeof receipt.id === "string" && receipt.id.length <= 200 && receipt.id) providerId = receipt.id;
    }
  } catch {
    // The request remains in the support inbox even if the mail provider is unavailable.
  }
  await db.prepare(`UPDATE support_requests SET email_status=?,provider_id=?
    WHERE id=? AND email_status='sending' AND email_attempt_at=?`)
    .bind(providerId ? "sent" : "failed", providerId, id, now).run();
}
