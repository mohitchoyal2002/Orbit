import { database, runtimeConfig } from "@/db/connection";
import { HttpError } from "@/lib/operations-access";
import { accountProblem, STOP_FOOTER, templateProblem, templateVariables, type TemplateButton } from "@/lib/whatsapp-shared";

// Checked against Meta's documentation in December 2026.
export const GRAPH_VERSION = "v27.0";

const setupNames = ["ORBIT_META_APP_ID", "ORBIT_META_APP_SECRET", "ORBIT_META_CONFIG_ID", "ORBIT_META_WEBHOOK_TOKEN", "ORBIT_META_TOKEN_KEY"] as const;
const setupRules: Record<typeof setupNames[number], RegExp> = {
  ORBIT_META_APP_ID: /^\d{5,20}$/, ORBIT_META_APP_SECRET: /^\S{16,}$/, ORBIT_META_CONFIG_ID: /^\d{5,20}$/,
  ORBIT_META_WEBHOOK_TOKEN: /^\S{24,}$/, ORBIT_META_TOKEN_KEY: /^\S{32,}$/,
};

export function metaSetup() {
  const env = runtimeConfig();
  const missing = setupNames.filter(name => !setupRules[name].test(env[name] ?? ""));
  return { ready: !missing.length, missing, appId: env.ORBIT_META_APP_ID ?? "", configId: env.ORBIT_META_CONFIG_ID ?? "", version: GRAPH_VERSION };
}

async function tokenKey() {
  const secret = runtimeConfig().ORBIT_META_TOKEN_KEY ?? "";
  if (!setupRules.ORBIT_META_TOKEN_KEY.test(secret)) throw new HttpError(503, "WhatsApp setup is incomplete.");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`whatsapp-token-v1:${secret}`));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}
// The workspace ID is part of the encryption, so one workspace's token cannot be read as another's.
export async function seal(clientId: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(clientId) }, await tokenKey(), new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(data)));
}
export async function unseal(clientId: string, value: string) {
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(clientId) }, await tokenKey(), bytes.slice(12));
  return new TextDecoder().decode(data);
}

// `certain` is false when Meta may have carried out the request even though no clear answer came back.
export class MetaError extends Error {
  constructor(public code: string, public certain: boolean, public detail = "", public wait = 0) { super(code); }
}
type GraphOptions = { token?: string; method?: "GET" | "POST" | "DELETE"; query?: Record<string, string>; body?: unknown; transport?: typeof fetch };

export async function graph<T>(path: string, { token, method = "GET", query, body, transport = fetch }: GraphOptions = {}): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
  for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
  let response: Response;
  try {
    response = await transport(url.toString(), {
      method, redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { throw new MetaError("unknown", false); }
  const data = await response.json().catch(() => null) as (T & { error?: { code?: number; message?: string; error_user_msg?: string } }) | null;
  if (!response.ok || data?.error) {
    const error = data?.error, wait = Number(response.headers.get("retry-after") ?? 0);
    throw new MetaError(error?.code === undefined ? `http_${response.status}` : String(error.code), response.status < 500, (error?.error_user_msg ?? "").slice(0, 300), Number.isFinite(wait) ? wait * 1000 : 0);
  }
  if (!data) throw new MetaError("unknown", false);
  return data;
}

type AccountRow = {
  client_id: string; waba_id: string; phone_id: string | null; token: string | null; pin: string | null; status: string;
};
export async function accountRow(clientId: string) {
  return database().prepare("SELECT client_id,waba_id,phone_id,token,pin,status FROM whatsapp_accounts WHERE client_id=?").bind(clientId).first<AccountRow>();
}
async function openAccount(clientId: string) {
  const row = await accountRow(clientId);
  if (!row?.token || !row.phone_id) throw new HttpError(409, "Connect your WhatsApp number first.");
  try { return { ...row, phoneId: row.phone_id, token: await unseal(clientId, row.token) }; }
  catch (error) {
    if (error instanceof HttpError) throw error;
    await raiseAccountProblem(clientId, "token");
    throw new HttpError(409, "OrbitFlow lost access to your WhatsApp account. Connect it again.");
  }
}
// Stops sending for the whole workspace. Campaigns stay paused until someone resumes them.
export async function raiseAccountProblem(clientId: string, code: string) {
  const problem = accountProblem(code), db = database(), now = Date.now();
  if (!problem) return;
  const statements = [db.prepare("UPDATE whatsapp_campaigns SET status='paused',error_code=?,updated_at=? WHERE client_id=? AND status='sending'").bind(problem, now, clientId)];
  if (problem !== "limit") statements.push(db.prepare("UPDATE whatsapp_accounts SET status='attention',error_code=?,updated_at=? WHERE client_id=? AND status IN ('connected','attention')").bind(problem, now, clientId));
  await db.batch(statements);
}
async function asHttp(error: unknown, clientId: string, message: string): Promise<never> {
  if (!(error instanceof MetaError)) throw error;
  if (accountProblem(error.code) === "token") {
    await raiseAccountProblem(clientId, "token");
    throw new HttpError(409, "OrbitFlow lost access to your WhatsApp account. Connect it again.");
  }
  throw new HttpError(error.certain ? 400 : 503, error.certain && error.detail ? error.detail : message);
}

type Phone = {
  id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string; status?: string;
  platform_type?: string; is_on_biz_app?: boolean; whatsapp_business_manager_messaging_limit?: string;
};
const phoneDetails = (id: string, token: string) => graph<Phone>(id, {
  token, query: { fields: "id,display_phone_number,verified_name,quality_rating,status,platform_type,is_on_biz_app,whatsapp_business_manager_messaging_limit" },
});

export async function connectWhatsApp(clientId: string, userId: string, input: { code: string; wabaId: string; phoneId?: string }) {
  if (!metaSetup().ready) throw new HttpError(409, "WhatsApp connection isn’t open yet. OrbitFlow still has to finish its setup with Meta.");
  const env = runtimeConfig(), db = database(), now = Date.now();
  let token: string, expires: number | undefined, phone: Phone;
  try {
    const grant = await graph<{ access_token?: string; expires_in?: number }>("oauth/access_token", {
      query: { client_id: env.ORBIT_META_APP_ID!, client_secret: env.ORBIT_META_APP_SECRET!, code: input.code },
    });
    if (!grant.access_token) throw new MetaError("unknown", false);
    token = grant.access_token;
    expires = grant.expires_in;
    // The IDs come from the browser. The new token proves which numbers this person may connect.
    const numbers = (await graph<{ data?: { id: string }[] }>(`${input.wabaId}/phone_numbers`, { token, query: { fields: "id", sort: "last_onboarded_time.desc", limit: "100" } })).data ?? [];
    const match = input.phoneId ? numbers.find(item => item.id === input.phoneId) : numbers[0];
    if (!match) throw new HttpError(400, "That WhatsApp account has no number you can connect. Open the sign-in again and add one.");
    phone = await phoneDetails(match.id, token);
  } catch (error) {
    if (!(error instanceof MetaError)) throw error;
    throw new HttpError(error.certain ? 400 : 503, "Meta didn’t confirm the connection. Open the sign-in again.");
  }
  const used = await db.prepare("SELECT client_id FROM whatsapp_accounts WHERE phone_id=? AND client_id!=?").bind(phone.id, clientId).first();
  if (used) throw new HttpError(409, "This number is already connected to another workspace. Disconnect it there first.");
  try { await graph(`${input.wabaId}/subscribed_apps`, { token, method: "POST" }); }
  catch (error) { if (error instanceof MetaError) throw new HttpError(503, "Meta didn’t turn on incoming messages. Open the sign-in again."); throw error; }

  const previous = await accountRow(clientId);
  const registered = !!phone.is_on_biz_app || (phone.status === "CONNECTED" && phone.platform_type === "CLOUD_API");
  const digits = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  const pin = previous?.phone_id === phone.id && previous.pin ? previous.pin : registered ? null : await seal(clientId, digits);
  const changed = !!previous && previous.waba_id !== input.wabaId;
  await db.batch([
    db.prepare(`INSERT INTO whatsapp_accounts(client_id,waba_id,phone_id,display_phone,verified_name,token,token_expires_at,pin,status,quality,limit_tier,on_app,connected_by,connected_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET waba_id=excluded.waba_id,phone_id=excluded.phone_id,display_phone=excluded.display_phone,
      verified_name=excluded.verified_name,token=excluded.token,token_expires_at=excluded.token_expires_at,pin=excluded.pin,status=excluded.status,error_code=NULL,
      quality=excluded.quality,limit_tier=excluded.limit_tier,on_app=excluded.on_app,connected_by=excluded.connected_by,connected_at=excluded.connected_at,updated_at=excluded.updated_at`)
      .bind(clientId, input.wabaId, phone.id, phone.display_phone_number ?? "", phone.verified_name ?? "", await seal(clientId, token), expires ? now + expires * 1000 : null, pin,
        registered ? "connected" : "needs_pin", phone.quality_rating ?? null, phone.whatsapp_business_manager_messaging_limit ?? null, phone.is_on_biz_app ? 1 : 0, userId, now, now),
    ...(changed ? [db.prepare("UPDATE whatsapp_templates SET status='DELETED',updated_at=? WHERE client_id=?").bind(now, clientId)] : []),
  ]);
  if (!registered) await registerNumber(clientId).catch(error => { if (!(error instanceof HttpError)) throw error; });
  await syncTemplates(clientId).catch(error => { if (!(error instanceof HttpError)) throw error; });
}

// A number that already has two-step verification needs the PIN its owner chose.
export async function registerNumber(clientId: string, pin?: string) {
  const account = await openAccount(clientId);
  const value = pin ?? (account.pin ? await unseal(clientId, account.pin) : "");
  if (!value) throw new HttpError(400, "Enter the 6-digit PIN for this number.");
  try { await graph(`${account.phoneId}/register`, { token: account.token, method: "POST", body: { messaging_product: "whatsapp", pin: value } }); }
  catch (error) {
    if (error instanceof MetaError && error.code === "133005") {
      await database().prepare("UPDATE whatsapp_accounts SET error_code='pin',updated_at=? WHERE client_id=? AND status='needs_pin'").bind(Date.now(), clientId).run();
      throw new HttpError(400, "That PIN didn’t work. Enter the two-step PIN already set for this number.");
    }
    if (error instanceof MetaError && ["133008", "133009", "133016"].includes(error.code)) throw new HttpError(429, "Too many tries. Wait before you try this number again.");
    return asHttp(error, clientId, "WhatsApp didn’t register the number. Try again in a few minutes.");
  }
  await database().prepare("UPDATE whatsapp_accounts SET status='connected',error_code=NULL,pin=?,updated_at=? WHERE client_id=?").bind(await seal(clientId, value), Date.now(), clientId).run();
}

export async function refreshAccount(clientId: string) {
  const account = await openAccount(clientId);
  try {
    const phone = await phoneDetails(account.phoneId, account.token);
    await database().prepare(`UPDATE whatsapp_accounts SET display_phone=?,verified_name=?,quality=?,limit_tier=?,on_app=?,
      status=CASE WHEN status='attention' THEN 'connected' ELSE status END,error_code=CASE WHEN status='needs_pin' THEN error_code END,updated_at=? WHERE client_id=?`)
      .bind(phone.display_phone_number ?? "", phone.verified_name ?? "", phone.quality_rating ?? null, phone.whatsapp_business_manager_messaging_limit ?? null, phone.is_on_biz_app ? 1 : 0, Date.now(), clientId).run();
  } catch (error) { return asHttp(error, clientId, "Meta didn’t answer. Try again in a minute."); }
}

export async function disconnectWhatsApp(clientId: string) {
  const db = database(), now = Date.now(), account = await accountRow(clientId);
  if (!account?.token) return;
  const shared = await db.prepare("SELECT client_id FROM whatsapp_accounts WHERE waba_id=? AND client_id!=? AND token IS NOT NULL").bind(account.waba_id, clientId).first();
  // The stored token is removed even if Meta cannot be reached.
  if (!shared) await openAccount(clientId).then(open => graph(`${account.waba_id}/subscribed_apps`, { token: open.token, method: "DELETE" })).catch(() => {});
  await db.batch([
    db.prepare("UPDATE whatsapp_accounts SET status='disconnected',error_code=NULL,phone_id=NULL,token=NULL,token_expires_at=NULL,pin=NULL,updated_at=? WHERE client_id=?").bind(now, clientId),
    db.prepare("UPDATE whatsapp_messages SET status='cancelled',error_code='disconnected',updated_at=? WHERE client_id=? AND status IN ('queued','retry')").bind(now, clientId),
    db.prepare("UPDATE whatsapp_campaigns SET status='cancelled',updated_at=? WHERE client_id=? AND status IN ('sending','paused')").bind(now, clientId),
  ]);
}

type Component = { type?: string; format?: string; text?: string; buttons?: { type?: string; text?: string; url?: string; phone_number?: string }[] };
type RemoteTemplate = { id: string; name: string; language: string; status: string; category: string; rejected_reason?: string; parameter_format?: string; components?: Component[] };
const buttonTypes: Record<string, TemplateButton["type"]> = { URL: "website", PHONE_NUMBER: "call", QUICK_REPLY: "reply" };

function readTemplate(remote: RemoteTemplate, now: number) {
  const part = (type: string) => remote.components?.find(item => item.type?.toUpperCase() === type);
  const header = part("HEADER"), buttons = part("BUTTONS")?.buttons ?? [], body = part("BODY")?.text ?? "";
  const media = !!header && header.format?.toUpperCase() !== "TEXT";
  // Templates made in WhatsApp Manager can need media or link values that OrbitFlow does not collect.
  const plain = !media && !header?.text?.includes("{{") && buttons.every(item => buttonTypes[item.type?.toUpperCase() ?? ""] && !item.url?.includes("{{"))
    && (remote.components ?? []).every(item => ["HEADER", "BODY", "FOOTER", "BUTTONS"].includes(item.type?.toUpperCase() ?? ""));
  return {
    id: crypto.randomUUID(), metaId: remote.id, name: remote.name, title: remote.name.replaceAll("_", " ").trim().replace(/^./, letter => letter.toUpperCase()),
    language: remote.language, category: remote.category, status: remote.status,
    reason: remote.rejected_reason && remote.rejected_reason !== "NONE" ? remote.rejected_reason : null,
    format: remote.parameter_format?.toLowerCase() === "named" ? "named" : "positional",
    sendable: body && plain && ["MARKETING", "UTILITY"].includes(remote.category) ? 1 : 0,
    header: header?.text ?? "", body, footer: part("FOOTER")?.text ?? "",
    buttons: JSON.stringify(buttons.map(item => ({ type: buttonTypes[item.type?.toUpperCase() ?? ""] ?? "reply", text: item.text ?? "", value: item.url ?? item.phone_number ?? "" }))), now,
  };
}

export async function syncTemplates(clientId: string) {
  const account = await openAccount(clientId), now = Date.now(), found: ReturnType<typeof readTemplate>[] = [];
  try {
    let after = "";
    for (let page = 0; page < 10; page++) {
      const result = await graph<{ data?: RemoteTemplate[]; paging?: { cursors?: { after?: string }; next?: string } }>(`${account.waba_id}/message_templates`, {
        token: account.token, query: { fields: "id,name,language,status,category,rejected_reason,parameter_format,components", limit: "100", ...(after ? { after } : {}) },
      });
      found.push(...(result.data ?? []).map(item => readTemplate(item, now)));
      after = result.paging?.next ? result.paging.cursors?.after ?? "" : "";
      if (!after) break;
    }
    if (after) throw new MetaError("unknown", false);
  } catch (error) { return asHttp(error, clientId, "Templates couldn’t be refreshed. Try again in a minute."); }
  const list = JSON.stringify(found), field = (name: string) => `json_extract(value,'$.${name}')`;
  await database().batch([
    database().prepare(`INSERT INTO whatsapp_templates(id,client_id,meta_id,name,title,language,category,status,reason,format,sendable,header,body,footer,buttons,created_at,updated_at)
      SELECT ${["id"].map(field)},?,${["metaId", "name", "title", "language", "category", "status", "reason", "format", "sendable", "header", "body", "footer", "buttons", "now", "now"].map(field).join(",")} FROM json_each(?) WHERE true
      ON CONFLICT(client_id,name,language) DO UPDATE SET meta_id=excluded.meta_id,category=excluded.category,status=excluded.status,reason=excluded.reason,format=excluded.format,
      sendable=excluded.sendable,header=excluded.header,body=excluded.body,footer=excluded.footer,buttons=excluded.buttons,updated_at=excluded.updated_at`).bind(clientId, list),
    // A template submitted moments ago may not be in Meta's list yet.
    database().prepare(`UPDATE whatsapp_templates SET status='DELETED',updated_at=? WHERE client_id=? AND status!='DELETED' AND created_at<?
      AND meta_id NOT IN (SELECT ${field("metaId")} FROM json_each(?))`).bind(now, clientId, now - 600000, list),
  ]);
}

export type TemplateInput = {
  title: string; category: "MARKETING" | "UTILITY"; language: string; header: string; body: string; examples: Record<string, string>; buttons: TemplateButton[];
};
export async function createTemplate(clientId: string, input: TemplateInput) {
  const problem = templateProblem(input.body);
  if (problem) throw new HttpError(400, problem);
  const account = await openAccount(clientId), db = database(), now = Date.now(), body = input.body.trim(), names = templateVariables(body);
  const examples = names.map(name => ({ param_name: name, example: name === "name" ? "Olivia Smith" : input.examples[name]?.trim() ?? "" }));
  const empty = examples.find(item => !item.example);
  if (empty) throw new HttpError(400, `Add an example for ${empty.param_name.replaceAll("_", " ")}.`);
  // Everyone who gets an offer must be able to see how to stop them.
  const footer = input.category === "MARKETING" ? STOP_FOOTER : "";
  const base = input.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "template";
  const taken = new Set((await db.prepare("SELECT name FROM whatsapp_templates WHERE client_id=?").bind(clientId).all<{ name: string }>()).results.map(row => row.name));
  let name = base;
  for (let number = 2; taken.has(name); number++) name = `${base}_${number}`;
  const buttons = [...input.buttons].sort((a, b) => Number(b.type === "reply") - Number(a.type === "reply"));
  let created: { id?: string; status?: string; category?: string };
  try {
    created = await graph(`${account.waba_id}/message_templates`, {
      token: account.token, method: "POST", body: {
        name, language: input.language, category: input.category, parameter_format: "named",
        components: [
          ...(input.header ? [{ type: "HEADER", format: "TEXT", text: input.header }] : []),
          { type: "BODY", text: body, ...(examples.length ? { example: { body_text_named_params: examples } } : {}) },
          ...(footer ? [{ type: "FOOTER", text: footer }] : []),
          ...(buttons.length ? [{ type: "BUTTONS", buttons: buttons.map(item => item.type === "website" ? { type: "URL", text: item.text, url: item.value }
            : item.type === "call" ? { type: "PHONE_NUMBER", text: item.text, phone_number: item.value } : { type: "QUICK_REPLY", text: item.text }) }] : []),
        ],
      },
    });
    if (!created.id) throw new MetaError("unknown", false);
  } catch (error) {
    if (error instanceof MetaError && !error.certain) throw new HttpError(503, "WhatsApp didn’t confirm the template. Refresh the list in a minute before you submit it again.");
    return asHttp(error, clientId, "WhatsApp didn’t accept this template. Check the text and try again.");
  }
  const id = crypto.randomUUID();
  await db.prepare(`INSERT INTO whatsapp_templates(id,client_id,meta_id,name,title,language,category,status,format,header,body,footer,buttons,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'named',?,?,?,?,?,?)
    ON CONFLICT(client_id,name,language) DO UPDATE SET meta_id=excluded.meta_id,title=excluded.title,status=excluded.status,updated_at=excluded.updated_at`)
    .bind(id, clientId, String(created.id), name, input.title, input.language, created.category ?? input.category, created.status ?? "PENDING", input.header, body, footer, JSON.stringify(buttons), now, now).run();
  return id;
}

export async function deleteTemplate(clientId: string, id: string) {
  const db = database();
  const row = await db.prepare("SELECT name,meta_id FROM whatsapp_templates WHERE id=? AND client_id=? AND status!='DELETED'").bind(id, clientId).first<{ name: string; meta_id: string }>();
  if (!row) throw new HttpError(404, "Template unavailable.");
  if (await db.prepare("SELECT id FROM whatsapp_campaigns WHERE template_id=? AND client_id=? AND status IN ('sending','paused')").bind(id, clientId).first()) {
    throw new HttpError(409, "A campaign is still using this template. Finish or cancel it first.");
  }
  const account = await openAccount(clientId);
  try { await graph(`${account.waba_id}/message_templates`, { token: account.token, method: "DELETE", query: { hsm_id: row.meta_id, name: row.name } }); }
  catch (error) { return asHttp(error, clientId, "WhatsApp didn’t delete the template. Try again in a minute."); }
  await db.prepare("UPDATE whatsapp_templates SET status='DELETED',updated_at=? WHERE id=? AND client_id=?").bind(Date.now(), id, clientId).run();
}

// Meta keeps received files for a limited time and only releases them to the connected account.
export async function openMedia(clientId: string, mediaId: string) {
  const account = await openAccount(clientId);
  try {
    const media = await graph<{ url?: string; mime_type?: string; file_size?: number }>(mediaId, { token: account.token, query: { phone_number_id: account.phoneId } });
    const url = new URL(media.url ?? "");
    if (url.protocol !== "https:" || !/(^|\.)(facebook\.com|fbsbx\.com|fbcdn\.net|whatsapp\.net)$/.test(url.hostname)) throw new MetaError("unknown", false);
    const file = await fetch(url.toString(), { headers: { Authorization: `Bearer ${account.token}` }, redirect: "manual", signal: AbortSignal.timeout(20000) });
    if (!file.ok || !file.body) throw new MetaError(`http_${file.status}`, false);
    return { body: file.body, type: (media.mime_type ?? "").split(";")[0].trim() || "application/octet-stream" };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(404, "This file is no longer available from WhatsApp.");
  }
}
