export type PlanId = "basic" | "premium";
// Amounts are in rupees.
export type Payment = { id: string; paidAt: number; amount: number; refunded: number; from: number | null; to: number | null };
export type Subscription = {
  // "ending" is cancelled but still paid for. "failed" was cancelled because every daily retry failed.
  state: "none" | "active" | "pending" | "paused" | "ending" | "failed";
  plan: PlanId | null;
  // The workspace is open while this is true, whatever the state says.
  open: boolean;
  // The end of the month that is paid for.
  paidUntil: number | null;
  canCancel: boolean;
  // Newest first.
  payments: Payment[];
};

// Prices are in rupees.
export const planPeriod = "month";
export const plans: { id: PlanId; name: string; price: number; available: boolean }[] = [
  { id: "basic", name: "Basic", price: 2999, available: true },
  { id: "premium", name: "AI Premium", price: 5999, available: false },
];

// UPI allows one automatic payment a month and up to three retries. Razorpay sends one retry a day.
export const AUTOPAY_RETRIES = 3;

// A workspace gets this many WhatsApp offers a month unless the admin sets another number for it.
export const OFFERS_PER_MONTH = 1000;

export const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const noSubscription: Subscription = { state: "none", plan: null, open: false, paidUntil: null, canCancel: false, payments: [] };

// A workspace without a subscription answers 402. Its subscription page says why and how to open it again.
export function leaveIfLocked(response: Response, clientId: string) {
  if (response.status !== 402) return false;
  window.location.assign(`/subscription?client=${clientId}`);
  return true;
}
