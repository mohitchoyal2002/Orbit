import { runtimeConfig } from "@/db/connection";
import { CallProviderError, voiceConnector } from "./voice-sarvam";
import { openingLine, voiceVariables, type VoiceSettings } from "./voice-shared";

type HybridConnector = {
  provider: "hybrid";
  agentPhoneNumber: string;
  origin: string;
  token: string;
};

export function resolveVoiceConnector(client: string, language: VoiceSettings["language"]) {
  const env = runtimeConfig();
  try {
    const clients = JSON.parse(env.ORBIT_HYBRID_VOICE_CLIENTS || "[]") as unknown;
    if (!Array.isArray(clients)) return null;
    if (!clients.includes(client)) {
      const connector = voiceConnector(client);
      return connector ? { ...connector, provider: "sarvam" as const } : null;
    }
    const origin = new URL(env.ORBIT_HYBRID_VOICE_URL || "");
    const phone = env.ORBIT_HYBRID_VOICE_CALLER_ID || "";
    const token = env.ORBIT_HYBRID_VOICE_TOKEN || "";
    if (origin.protocol !== "https:" || origin.username || origin.password ||
      !/^\+?[0-9]{8,15}$/.test(phone) || token.length < 32 ||
      (language !== "Hindi" && language !== "English")) return null;
    return { provider: "hybrid", agentPhoneNumber: phone, origin: origin.origin, token } satisfies HybridConnector;
  } catch {
    return null;
  }
}

async function gatewayRequest(connector: HybridConnector, path: string, transport: typeof fetch, data?: object) {
  try {
    return await transport(new URL(path, connector.origin), {
      method: data ? "POST" : "GET",
      headers: { Authorization: `Bearer ${connector.token}`, "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw new CallProviderError("hybrid_gateway_unreachable", true);
  }
}

export async function checkHybridConnection(connector: HybridConnector) {
  const response = await gatewayRequest(connector, "/ready", fetch);
  if (!response.ok) throw new CallProviderError(`hybrid_gateway_${response.status}`, false);
  return { ok: true };
}

export async function placeHybridCall(connector: HybridConnector, settings: VoiceSettings,
  lead: { name: string; brief: string; phone: string; campaign?: boolean }, businessName: string,
  callback: string, attemptId: string, transport: typeof fetch) {
  const variables = voiceVariables(settings, lead, businessName);
  const response = await gatewayRequest(connector, "/calls", transport, {
    attemptId, callback, variables, phone: lead.phone, callerId: connector.agentPhoneNumber,
    greeting: !lead.campaign && settings.language === "Hindi"
      ? `नमस्ते! मैं ${variables.business_name} की एआई कॉलिंग असिस्टेंट हूँ। आपकी पूछताछ के बारे में कॉल है। फ़ॉलो-अप के लिए बातचीत के लिखित नोट्स रखे जाएँगे। क्या अभी बात करना ठीक रहेगा?`
      : openingLine(variables.business_name, settings.language, lead.campaign),
  });
  if (!response.ok) {
    throw new CallProviderError(`hybrid_gateway_${response.status}`,
      response.status >= 500 || response.status === 408 || response.status === 409 || response.status < 400);
  }
  const result = await response.json().catch(() => null) as { providerId?: unknown } | null;
  if (typeof result?.providerId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(result.providerId)) {
    throw new CallProviderError("hybrid_attempt_id_missing", true);
  }
  return result.providerId;
}
