import { env } from "cloudflare:workers";

export function database(): D1Database {
  if (!env.DB) throw new Error("Database binding is unavailable");
  return env.DB;
}

export function runtimeConfig() {
  return env as unknown as {
    ORBIT_ADMIN_EMAIL: string; ORBIT_RATE_LIMIT_SALT: string;
    ORBIT_CONNECTORS_JSON?: string; ORBIT_RUNNER_TOKEN?: string;
    ORBIT_COACHING_CONNECTORS_JSON?: string;
    ORBIT_GEMINI_KEY?: string; ORBIT_GEMINI_MODEL?: string;
    ORBIT_RESEND_KEY?: string; ORBIT_EMAIL_FROM?: string;
    ORBIT_GOOGLE_CLIENT_ID?: string; ORBIT_GOOGLE_CLIENT_SECRET?: string; ORBIT_TEST_ORIGIN?: string;
    ORBIT_VOICE_CONNECTORS_JSON?: string;
    ORBIT_VOICE_AGENT_VERSIONS_JSON?: string;
    ORBIT_PRIDE_VOICE_CONNECTOR_JSON?: string;
    ORBIT_HYBRID_VOICE_CLIENTS?: string;
    ORBIT_HYBRID_VOICE_URL?: string;
    ORBIT_HYBRID_VOICE_CALLER_ID?: string;
    ORBIT_HYBRID_VOICE_TOKEN?: string;
    ORBIT_SARVAM_KEY?: string;
    ORBIT_SARVAM_VOICE_KEY?: string;
    ORBIT_META_APP_ID?: string; ORBIT_META_APP_SECRET?: string;
    ORBIT_META_CONFIG_ID?: string; ORBIT_META_WEBHOOK_TOKEN?: string;
    ORBIT_META_TOKEN_KEY?: string;
    ORBIT_RAZORPAY_KEY_ID?: string; ORBIT_RAZORPAY_KEY_SECRET?: string;
    ORBIT_RAZORPAY_WEBHOOK_SECRET?: string; ORBIT_RAZORPAY_INTERNATIONAL?: string;
  };
}
