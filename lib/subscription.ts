export type PlanId = "basic" | "premium";
export const currencies = ["INR", "USD", "GBP", "EUR"] as const;
export type Currency = typeof currencies[number];
export type PayMethod = "upi" | "card" | "other";
// Amounts are in whole units of the currency, not in paise or cents.
export type Payment = { id: string; paidAt: number; currency: Currency; amount: number; refunded: number; from: number | null; to: number | null };
export type Subscription = {
  // "ending" is cancelled but still paid for. "failed" was cancelled because every daily retry failed.
  state: "none" | "active" | "pending" | "paused" | "ending" | "failed";
  plan: PlanId | null;
  // What the workspace pays in, or would pay in.
  currency: Currency;
  // False while payment in this currency is not open yet.
  payable: boolean;
  method: PayMethod | null;
  // The workspace is open while this is true, whatever the state says.
  open: boolean;
  // The end of the month that is paid for.
  paidUntil: number | null;
  canCancel: boolean;
  // Newest first.
  payments: Payment[];
};

export const planPeriod = "month";
export const plans: { id: PlanId; name: string; prices: Record<Currency, number>; available: boolean }[] = [
  { id: "basic", name: "Basic", prices: { INR: 2999, USD: 49, GBP: 39, EUR: 45 }, available: true },
  { id: "premium", name: "AI Premium", prices: { INR: 5999, USD: 99, GBP: 79, EUR: 89 }, available: false },
];

const euCountries = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "));

// Without a country, for example in local development, prices are in rupees.
export function currencyFor(country: string | null): Currency {
  if (!country || country === "IN") return "INR";
  if (country === "GB") return "GBP";
  return euCountries.has(country) ? "EUR" : "USD";
}

// UPI allows one automatic payment a month and up to three retries. Razorpay sends one retry a day, for cards too.
export const AUTOPAY_RETRIES = 3;

// A workspace gets this many WhatsApp offers a month unless the admin sets another number for it.
export const OFFERS_PER_MONTH = 1000;

export const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const currencyNames: Record<Currency, string> = { INR: "Indian rupees", USD: "US dollars", GBP: "British pounds", EUR: "euros" };
const locales = { USD: "en-US", GBP: "en-GB", EUR: "en-IE" };

export const money = (amount: number, currency: Currency) => currency === "INR" ? rupees.format(amount)
  : new Intl.NumberFormat(locales[currency], { style: "currency", currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);

export const noSubscription: Subscription = { state: "none", plan: null, currency: "INR", payable: true, method: null, open: false, paidUntil: null, canCancel: false, payments: [] };

// A workspace without a subscription answers 402. Its subscription page says why and how to open it again.
export function leaveIfLocked(response: Response, clientId: string) {
  if (response.status !== 402) return false;
  window.location.assign(`/subscription?client=${clientId}`);
  return true;
}
