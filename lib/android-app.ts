// Public certificate only. The private Android signing key is stored separately.
export const ANDROID_PACKAGE = "work.orbitflow.app";
export const ANDROID_CERTIFICATE_SHA256 = "10:49:26:9D:50:00:19:28:55:02:9E:1F:48:71:9D:C4:84:06:01:91:D5:C6:73:DC:5A:9F:6E:D9:A7:91:59:E9";

export function androidAppAssociation(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== "/.well-known/assetlinks.json") return null;
  const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
  }
  const associations = ["app.orbitflow.work", "admin.orbitflow.work"].includes(url.hostname) ? [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [ANDROID_CERTIFICATE_SHA256] },
  }] : [];
  return new Response(request.method === "HEAD" ? null : JSON.stringify(associations), { headers });
}
