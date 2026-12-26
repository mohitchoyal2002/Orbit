/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { COUNTRY_HEADER, domainRedirect, SITE_HOST_HEADER, surfaceForHostname } from "../lib/site-domains";
import { processVoiceCalls } from "../lib/voice";
import { runAll } from "../lib/runner";
import { androidAppAssociation } from "../lib/android-app";
import { processWhatsApp } from "../lib/whatsapp-messages";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const androidAssociation = androidAppAssociation(request);
    if (androidAssociation) return androidAssociation;
    const redirect = domainRedirect(request);
    if (redirect) return redirect;

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(SITE_HOST_HEADER, url.hostname);
    const country = (request.cf as { country?: string } | undefined)?.country;
    if (country) requestHeaders.set(COUNTRY_HEADER, country); else requestHeaders.delete(COUNTRY_HEADER);
    const result = await handler.fetch(new Request(request, { headers: requestHeaders }), env, ctx);
    const response = new Response(result.body, result);
    // Respond promptly to the form, then drain durable call jobs within the Worker's
    // lifetime. No browser tab is needed. Timed retries also use the dedicated runner.
    const scopedCalls=["/api/voice/campaigns","/api/pride"].includes(url.pathname)?result.headers.get("X-Orbit-Drain-Calls"):null;
    response.headers.delete("X-Orbit-Drain-Calls");
    if(request.method==="POST"&&result.ok&&(/^\/api\/(intake|widget|coaching)(\/|$)/.test(url.pathname)||url.pathname==="/api/operations"||url.pathname.startsWith("/api/voice/webhook/")||scopedCalls)) {
      ctx.waitUntil(processVoiceCalls(scopedCalls||undefined).catch(()=>{console.error("Call queue processing deferred to runner");}));
    }
    // Delivery reports arrive while a campaign is sending, so each one also sends the next few messages.
    if (request.method === "POST" && result.ok && /^\/api\/whatsapp(\/webhook)?$/.test(url.pathname)) {
      ctx.waitUntil(processWhatsApp().catch(() => { console.error("WhatsApp queue processing deferred to runner"); }));
    }
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", url.pathname.startsWith("/api/auth/")||url.pathname.startsWith("/api/voice/") ? "no-referrer" : "strict-origin-when-cross-origin");
    response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    response.headers.set("Content-Security-Policy", "object-src 'none'; base-uri 'self'; form-action 'self'");
    if (surfaceForHostname(url.hostname) !== "marketing" || url.pathname.startsWith("/studio") || url.pathname.startsWith("/portal") || url.pathname.startsWith("/coaching") || url.pathname.startsWith("/api/") || ["/login", "/logout", "/tracking", "/widget-demo", "/signed-out", "/calling", "/subscription", "/whatsapp"].includes(url.pathname)) {
      if (url.pathname !== "/api/workspace-logo") response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return response;
  },

  // Runs only where cloudflare/wrangler.jsonc sets a cron. Sites has no scheduler and uses the GitHub workflow.
  async scheduled(_event: unknown, _env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runAll());
  },
};

export default worker;
