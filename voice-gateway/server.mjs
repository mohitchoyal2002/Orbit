import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import { createProviders } from "./providers.mjs";
import { handleConversation } from "./conversation.mjs";

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function httpsOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Expected an HTTPS origin");
  return url.origin;
}

const config = {
  origin: httpsOrigin(required("VOICE_GATEWAY_PUBLIC_URL")),
  orbitOrigin: httpsOrigin(required("VOICE_GATEWAY_ORBIT_URL")),
  token: required("ORBIT_HYBRID_VOICE_TOKEN"),
  account: required("EXOTEL_ACCOUNT_SID"),
  exotelAuth: Buffer.from(`${required("EXOTEL_API_KEY")}:${required("EXOTEL_API_TOKEN")}`).toString("base64"),
  callerId: required("EXOTEL_CALLER_ID"),
  sarvamKey: required("SARVAM_API_KEY"),
  groqKey: required("GROQ_API_KEY"),
  hindiVoice: process.env.GOOGLE_HINDI_VOICE || "hi-IN-Chirp3-HD-Achernar",
  englishVoice: process.env.GOOGLE_ENGLISH_VOICE || "en-IN-Chirp3-HD-Achernar",
  googleEndpoint: process.env.GOOGLE_TTS_ENDPOINT,
};
if (config.token.length < 32 || !/^[\w-]{1,100}$/.test(config.account) ||
  !/^\+?[0-9]{8,15}$/.test(config.callerId) ||
  !/^hi-IN-Chirp3-HD-[A-Za-z]+$/.test(config.hindiVoice) ||
  !/^en-IN-Chirp3-HD-[A-Za-z]+$/.test(config.englishVoice)) throw new Error("Invalid gateway configuration");

const providers = createProviders(config);
const sessions = new Map();
const attempts = new Map();
const websocket = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });

function json(res, status, data = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function read(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("body_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function authorized(req) {
  const supplied = Buffer.from(req.headers.authorization || "");
  const expected = Buffer.from(`Bearer ${config.token}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function validCall(data) {
  if (!data || !/^[a-f0-9-]{36}$/.test(data.attemptId) ||
    !/^\+[1-9]\d{7,14}$/.test(data.phone) || data.callerId !== config.callerId ||
    typeof data.greeting !== "string" || !data.greeting.trim() || data.greeting.length > 600 ||
    !["Hindi", "English"].includes(data.variables?.preferred_language)) return false;
  for (const key of ["business_name", "business_context", "role_context", "lead_name", "enquiry_context"]) {
    if (typeof data.variables[key] !== "string") return false;
  }
  try {
    const callback = new URL(data.callback);
    return callback.origin === config.orbitOrigin && !callback.username && !callback.password &&
      callback.pathname === `/api/voice/webhook/${data.attemptId}` &&
      /^[a-f0-9-]{72}$/.test(callback.searchParams.get("token") || "");
  } catch { return false; }
}

function finish(session, status, duration) {
  if (session.result || !session.callId) return;
  session.result = (async () => {
    const transcript = session.transcript.slice(-35);
    let notes = {};
    if (status === "connected") {
      try { notes = await providers.summarize(transcript); } catch { session.incomplete = true; }
      if (session.incomplete) notes.outcome = "unknown";
    }
    if (session.optedOut) {
      Object.assign(notes, { do_not_call: true, outcome: "do_not_call" });
      notes.summary ||= "The caller asked to stop future calls.";
    }
    const payload = JSON.stringify({
      attempt_id: session.callId, status, duration,
      channel_info: { channel_type: "v2v", channel_provider: "exotel", agent_phone_number: config.callerId },
      final_agent_variables: notes, interaction_transcript: transcript,
    });
    for (const delay of [0, 1000, 4000]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      try {
        const response = await fetch(session.callback, {
          method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(8000), body: payload,
        });
        if (response.ok) return;
        if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
      } catch { /* Replay exactly the same payload. */ }
    }
    console.error("orbit_voice_result_delivery_failed");
  })();
}

async function dial(req, res) {
  let data;
  try { data = JSON.parse(await read(req, 40000)); } catch { return json(res, 400); }
  if (!validCall(data)) return json(res, 422);
  if (attempts.has(data.attemptId)) return json(res, 409);
  if (sessions.size >= 100) return json(res, 429);
  const key = randomBytes(32).toString("hex");
  const callbackKey = randomBytes(32).toString("hex");
  const session = { ...data, callbackKey, transcript: [] };
  sessions.set(key, session);
  attempts.set(data.attemptId, key);
  setTimeout(() => {
    sessions.delete(key);
    attempts.delete(data.attemptId);
  }, 15 * 60000).unref();

  const stream = new URL("/media", config.origin);
  stream.protocol = "wss:";
  stream.searchParams.set("sample-rate", "8000");
  stream.searchParams.set("orbit_session", key);
  // Separate random token for terminal webhooks so it cannot authorize media.
  const terminal = new URL(`/terminal/${key}/${callbackKey}`, config.origin);
  const form = new URLSearchParams({
    From: data.phone, CallerId: config.callerId, StreamUrl: stream.href, StreamType: "bidirectional",
    Record: "false", TimeLimit: "300", StatusCallback: terminal.href, CustomField: data.attemptId,
  });
  form.append("StatusCallbackEvents[]", "terminal");
  const response = await fetch(`https://api.in.exotel.com/v1/Accounts/${config.account}/Calls/connect.json`, {
    method: "POST", headers: { Authorization: `Basic ${config.exotelAuth}` }, body: form,
    redirect: "manual", signal: AbortSignal.timeout(9500),
  });
  if (!response.ok) {
    const rejected = response.status >= 400 && response.status < 500 && response.status !== 408;
    return json(res, rejected ? 422 : 502);
  }
  const providerId = (await response.json()).Call?.Sid;
  if (typeof providerId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(providerId) ||
    session.callId && providerId !== session.callId) return json(res, 502);
  session.callId = providerId;
  return json(res, 200, { providerId });
}

async function terminal(req, res, session) {
  let event;
  const raw = await read(req, 20000);
  const contentType = req.headers["content-type"] || "application/x-www-form-urlencoded";
  if (contentType.includes("application/json")) event = JSON.parse(raw);
  else if (contentType.includes("multipart/form-data")) {
    event = Object.fromEntries(await new Response(raw, { headers: { "Content-Type": contentType } }).formData());
  } else event = Object.fromEntries(new URLSearchParams(raw.toString()));
  const status = { completed: "connected", busy: "busy", "no-answer": "no_answer", failed: "failed", canceled: "failed" }[event.Status];
  if (!["connected", "busy", "no_answer", "failed"].includes(status) ||
    (event.EventType && event.EventType !== "terminal") ||
    typeof event.CallSid !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(event.CallSid) ||
    session.callId && event.CallSid !== session.callId ||
    event.CustomField && event.CustomField !== session.attemptId) return json(res, 409);
  session.callId = event.CallSid;
  const value = Number(event.ConversationDuration);
  const duration = Number.isFinite(value) && value >= 0 && value <= 86400 ? value : undefined;
  // A terminal event can precede the final WebSocket frame.
  if (!session.startedAt) setTimeout(() => {
    if (!session.startedAt) finish(session, status, duration);
  }, status === "connected" ? 1500 : 0).unref();
  return json(res, 200);
}

const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
  try {
    const { pathname } = new URL(req.url, config.origin);
    const terminalRoute = pathname.match(/^\/terminal\/([a-f0-9]{64})\/([a-f0-9]{64})$/);
    if (req.method === "POST" && terminalRoute) {
      const session = sessions.get(terminalRoute[1]);
      if (!session || !timingSafeEqual(Buffer.from(session.callbackKey), Buffer.from(terminalRoute[2]))) return json(res, 404);
      return await terminal(req, res, session);
    }
    if (!authorized(req)) return json(res, 401);
    if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ok: true });
    if (req.method === "POST" && pathname === "/calls") return await dial(req, res);
    return json(res, 404);
  } catch {
    if (!res.headersSent) json(res, 502);
  }
});

let openSockets = 0;
server.on("upgrade", (req, socket, head) => {
  if (!/^\/media(?:\?|$)/.test(req.url || "") || openSockets >= 100) {
    socket.destroy();
    return;
  }
  websocket.handleUpgrade(req, socket, head, peer => {
    openSockets++;
    let conversation;
    const startTimeout = setTimeout(() => peer.close(1008), 4000);
    peer.on("error", () => { peer.terminate(); });
    peer.on("close", () => {
      openSockets--;
      clearTimeout(startTimeout);
      conversation?.stop();
    });
    peer.on("message", bytes => {
      let message;
      try { message = JSON.parse(bytes); } catch { peer.close(1008); return; }
      if (!message || typeof message !== "object") { peer.close(1008); return; }
      if (conversation) { conversation.receive(message); return; }
      if (message?.event === "connected") return;
      const start = message?.start;
      const session = sessions.get(start?.custom_parameters?.orbit_session);
      if (message?.event !== "start" || !session || session.startedAt || session.result ||
        start.account_sid !== config.account || String(start.media_format?.sample_rate) !== "8000" ||
        typeof start.stream_sid !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(start.stream_sid) ||
        typeof start.call_sid !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(start.call_sid) ||
        session.callId && session.callId !== start.call_sid) {
        peer.close(1008);
        return;
      }
      clearTimeout(startTimeout);
      session.startedAt = Date.now();
      session.callId = start.call_sid;
      conversation = handleConversation(peer, start.stream_sid, session, providers, () => {
        finish(session, "connected", (Date.now() - session.startedAt) / 1000);
      });
    });
  });
});

server.listen(Number(process.env.PORT || 8080), process.env.HOST || "0.0.0.0", () => console.info("OrbitFlow voice gateway ready"));
