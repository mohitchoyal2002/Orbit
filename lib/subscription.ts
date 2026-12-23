export type PlanId = "basic" | "premium";
export type Subscription = {
  // "locked" is the page a client lands on when the portal needs a subscription.
  status: "none" | "locked" | "active";
  plan: PlanId | null;
  renewsAt: number | null;
};

// Prices are in rupees.
export const planPeriod = "month";
export const plans: { id: PlanId; name: string; price: number; available: boolean }[] = [
  { id: "basic", name: "Basic", price: 2999, available: true },
  { id: "premium", name: "AI Premium", price: 5999, available: false },
];

// A workspace gets this many WhatsApp offers a month unless the admin sets another number for it.
export const OFFERS_PER_MONTH = 1000;

export const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

// Billing is not connected, so nobody is subscribed and nobody is locked out yet.
export function currentSubscription(preview?: string): Subscription {
  if (preview === "locked") return { status: "locked", plan: null, renewsAt: null };
  if (preview === "active") return { status: "active", plan: "basic", renewsAt: Date.now() + 30 * 86400000 };
  return { status: "none", plan: null, renewsAt: null };
}
