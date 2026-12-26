export const BODY_LIMIT = 1024;
export const REPLY_LIMIT = 4096;
export const REPLY_WINDOW = 86400000;
export const STOP_FOOTER = "Reply STOP to opt out";

export const templateLanguages = [
  { code: "en", name: "English" }, { code: "hi", name: "Hindi" }, { code: "mr", name: "Marathi" },
  { code: "gu", name: "Gujarati" }, { code: "bn", name: "Bengali" }, { code: "pa", name: "Punjabi" },
  { code: "ta", name: "Tamil" }, { code: "te", name: "Telugu" }, { code: "kn", name: "Kannada" },
  { code: "ml", name: "Malayalam" }, { code: "ur", name: "Urdu" },
] as const;
export const languageName = (code: string) => templateLanguages.find(item => item.code === code)?.name ?? code;

export type TemplateButton = { type: "website" | "call" | "reply"; text: string; value: string };
export type WhatsAppTemplate = {
  id: string; title: string; language: string; category: string; status: string; reason: string | null;
  sendable: number; header: string; body: string; footer: string; buttons: TemplateButton[]; updated_at: number;
};
export type WhatsAppConnection = {
  status: "connected" | "needs_pin" | "attention" | "disconnected"; error_code: string | null;
  display_phone: string; verified_name: string; quality: string | null; limit_tier: string | null;
  on_app: number; token_expires_at: number | null; connected_at: number;
};
export type WhatsAppCampaign = {
  id: string; title: string; audience: string; status: "sending" | "paused" | "cancelled" | "done"; error_code: string | null;
  created_at: number; total: number; sent: number; delivered: number; read: number; failed: number; review: number; waiting: number;
  reasons: { code: string; count: number }[];
};
export type WhatsAppChat = {
  id: string; name: string; phone: string | null; opted_out_at: number | null; last_inbound_at: number | null; last_message_at: number | null;
  unread: number; last: { body: string; kind: string; direction: string } | null;
};
export type WhatsAppMessage = {
  id: string; direction: "inbound" | "outbound" | "app"; kind: string; body: string; status: string; error_code: string | null;
  media: number; campaign: number; created_at: number;
};

// Meta's INR list rates for messages to India, before GST. They are the same on its October 2026 and January 2027 cards.
export const INDIA_RATES = { marketing: 0.8631, utility: 0.115, authentication: 0.115, service: 0.115 };

export type OfferAllowance = { limit: number; used: number; waiting: number; resetsAt: number };
const count = new Intl.NumberFormat("en");
export const offerResetDay = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" });
export const offersLeft = ({ limit, used, waiting }: OfferAllowance) => Math.max(0, limit - used - waiting);
export function offerShortage(offers: OfferAllowance, needed: number) {
  const left = offersLeft(offers);
  if (needed <= left) return null;
  const held = offers.waiting ? ` ${count.format(offers.waiting)} more ${offers.waiting === 1 ? "is" : "are"} held for messages that haven’t gone out.` : "";
  return left ? `This needs ${count.format(needed)} offers, and you have ${count.format(left)} left this month.${held} Choose a smaller group, or ask OrbitFlow for more.`
    : `You have no offers left this month.${held} They start again on ${offerResetDay.format(offers.resetsAt)}, or you can ask OrbitFlow for more.`;
}

const variable = /\{\{\s*([a-z_]+|\d+)\s*\}\}/g;

export function templateVariables(body: string) {
  return [...new Set([...body.matchAll(variable)].map(match => match[1]))];
}

export function fillTemplate(body: string, values: Record<string, string>) {
  return body.replace(variable, (blank, key: string) => values[key]?.trim() || blank);
}

export const blankName = (name: string) => /^\d+$/.test(name) ? `Blank ${name}` : name.replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());

// WhatsApp rejects these during review, so the editor catches them before the wait.
export function templateProblem(body: string) {
  const text = body.trim(), names = templateVariables(text);
  if (!text) return "Write your message.";
  if (text.length > BODY_LIMIT) return `Keep the message under ${BODY_LIMIT} characters.`;
  if (/\{\{|\}\}/.test(text.replace(variable, ""))) return "Write blanks like {{offer}}, using small letters only.";
  if (names.some(name => /^\d+$/.test(name))) return "Name each blank with a word, such as {{offer}}.";
  if (/^\{\{|\}\}$/.test(text)) return "Add a word before the first blank and after the last one.";
  if (/\}\}\s*\{\{/.test(text)) return "Put a word between two blanks.";
  if (text.replace(variable, " ").split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length < names.length * 2 + 1) return "Add a few more words around the blanks.";
  return null;
}

export const templateStatus: Record<string, { label: string; tone: string }> = {
  APPROVED: { label: "Approved", tone: "won" },
  PENDING: { label: "In review", tone: "contacted" },
  IN_APPEAL: { label: "In review", tone: "contacted" },
  REJECTED: { label: "Rejected", tone: "lost" },
  PAUSED: { label: "Paused", tone: "new" },
  DISABLED: { label: "Turned off", tone: "lost" },
};
export const templateReasons: Record<string, string> = {
  ABUSIVE_CONTENT: "WhatsApp found content that breaks its rules.",
  PROMOTIONAL: "WhatsApp found content that breaks its rules.",
  SCAM: "WhatsApp thought the message looked like a scam.",
  INCORRECT_CATEGORY: "The text didn’t match its type. Offers must use Marketing.",
  TAG_CONTENT_MISMATCH: "The text didn’t match its type. Offers must use Marketing.",
  INVALID_FORMAT: "The format isn’t allowed. Check the blanks and links.",
};

const failures: Record<string, string> = {
  opted_out: "They asked you to stop.",
  no_permission: "No permission to send offers is recorded.",
  window_closed: "The 24-hour reply window had closed.",
  stale: "It waited too long, so we didn’t send it.",
  send_interrupted: "We couldn’t confirm this one. Check with them before sending it again.",
  unknown: "We couldn’t confirm this one. Check with them before sending it again.",
  "130472": "WhatsApp left them out of marketing messages.",
  "130497": "WhatsApp doesn’t allow your business to message this country.",
  "131026": "This number can’t get WhatsApp messages.",
  "131047": "The 24-hour reply window had closed.",
  "131049": "WhatsApp held it back. It limits how many offers one person gets, and does not deliver offers to phones in the United States.",
  "131050": "They turned off offers from you in WhatsApp.",
};
export const failureReason = (code: string | null) =>
  failures[code ?? ""] ?? (accountProblem(code ?? "") ? accountProblems[accountProblem(code ?? "")!] : `WhatsApp didn’t accept it${code ? ` (code ${code.replace("http_", "")})` : ""}.`);

export type AccountProblem = "token" | "payment" | "restricted" | "unregistered" | "removed" | "limit" | "template" | "stale" | "offers";
export const accountProblems: Record<AccountProblem, string> = {
  token: "OrbitFlow lost access to your WhatsApp account. Connect it again.",
  payment: "Meta needs a payment method before it sends more messages. Add one in WhatsApp Manager.",
  restricted: "Meta has restricted your WhatsApp account. Open WhatsApp Manager to see why.",
  unregistered: "Your number isn’t registered with WhatsApp. Connect it again.",
  removed: "OrbitFlow was removed from your WhatsApp account. Connect it again.",
  limit: "WhatsApp limited this number because too many people blocked or reported it. Wait a day before you resume.",
  template: "WhatsApp no longer accepts this template. Check it in Templates.",
  stale: "It was stopped for over a day, so we paused it. Check that the message is still right.",
  offers: "This month’s offers are used up. Resume it when you have more.",
};
const problemCodes: Record<AccountProblem, string[]> = {
  token: ["190", "0", "10", "200", "131005", "token"], payment: ["131042", "payment"], restricted: ["368", "131031", "restricted"],
  unregistered: ["131045", "133010", "unregistered"], removed: ["removed"], limit: ["131048", "limit"],
  template: ["132000", "132001", "132005", "132007", "132012", "132015", "132016", "template"], stale: ["stale_campaign"], offers: [],
};
// Problems that stop every message, not only the one that failed.
export function accountProblem(code: string): AccountProblem | null {
  return (Object.keys(problemCodes) as AccountProblem[]).find(key => problemCodes[key].includes(code)) ?? null;
}

export function dailyLimit(tier: string | null) {
  const size = /^TIER_(\d+)(K?)$/.exec(tier ?? "");
  return size ? Number(size[1]) * (size[2] ? 1000 : 1) : null;
}

export function formatPhone(phone: string | null) {
  const digits = (phone ?? "").replace(/\D/g, "");
  return /^91\d{10}$/.test(digits) ? `+91 ${digits.slice(2, 7)} ${digits.slice(7)}` : digits ? `+${digits}` : "";
}

export const mediaLabels: Record<string, string> = {
  image: "Photo", video: "Video", audio: "Voice message", document: "Document", sticker: "Sticker",
  location: "Location", contacts: "Contact card", reaction: "Reaction", unsupported: "A message WhatsApp can’t show here",
};
