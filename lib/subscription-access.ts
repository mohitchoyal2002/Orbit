import { database, runtimeConfig } from "@/db/connection";

// Razorpay retries a failed payment for three days, and an update from it can be late.
const GRACE = 7 * 86400000;

export function billingSetup() {
  const env = runtimeConfig();
  const keyId = env.ORBIT_RAZORPAY_KEY_ID?.trim() ?? "", secret = env.ORBIT_RAZORPAY_KEY_SECRET?.trim() ?? "";
  const webhookSecret = env.ORBIT_RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";
  const live = keyId.startsWith("rzp_live_");
  // Without the webhook a live workspace would not hear about renewals, so live payments wait for it.
  const ready = /^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId) && !!secret && (!live || webhookSecret.length >= 16);
  // Razorpay refuses other currencies until it has approved International Cards for the account.
  const international = env.ORBIT_RAZORPAY_INTERNATIONAL?.trim() === "on";
  return { ready, live, keyId, secret, webhookSecret, international };
}

// The studio owner can turn the lock off on the admin dashboard. Without a saved choice it is on.
export const lockOffSql = "EXISTS(SELECT 1 FROM platform_settings WHERE key='subscription_lock' AND value='off')";

// Used with `subscriptions sub`. A payment that has not arrived yet keeps the workspace open for a few more days.
export const subscriptionOpenSql = (now = Date.now()) => `(COALESCE(sub.paid_until,0)>${now} OR (sub.status IN ('authenticated','active') AND COALESCE(sub.paid_until,sub.created_at)>${now - GRACE})
  OR (sub.status='pending' AND COALESCE(sub.paid_until,0)>${now - GRACE}))`;

// `client` is a column name or "?", never a value from a request.
export const subscribedSql = (client: string, now = Date.now()) =>
  `EXISTS(SELECT 1 FROM subscriptions sub WHERE sub.client_id=${client} AND sub.live=${+billingSetup().live} AND ${subscriptionOpenSql(now)})`;

// A workspace keeps the currency it paid in last, so a trip abroad does not change its price. NULL before the first payment.
export const workspaceCurrencySql = (client: string) =>
  `(SELECT sub.currency FROM subscriptions sub WHERE sub.client_id=${client} AND sub.live=${+billingSetup().live} AND sub.started_at IS NOT NULL ORDER BY sub.created_at DESC,sub.id LIMIT 1)`;

// True for every workspace while the lock is off or nobody can pay yet. Demo workspaces are never locked.
export function workspaceOpenSql(client: string, now = Date.now()) {
  if (!billingSetup().ready) return "(1=1)";
  return `(${lockOffSql} OR ${subscribedSql(client, now)} OR EXISTS(SELECT 1 FROM coaching_settings demo WHERE demo.client_id=${client} AND demo.is_demo=1))`;
}

export async function workspaceLocked(clientId: string) {
  if (!billingSetup().ready) return false;
  return !await database().prepare(`SELECT c.id FROM clients c WHERE c.id=? AND ${workspaceOpenSql("c.id")}`).bind(clientId).first();
}
