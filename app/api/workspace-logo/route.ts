import { database } from "@/db/connection";
import { clientAccess, endpoint, HttpError } from "@/lib/operations-access";

// The subscription page of a locked workspace shows the logo too. A new logo gets a new `v`, so this one can be kept.
export const GET = (request: Request) => endpoint(async () => {
  const client = new URL(request.url).searchParams.get("client") ?? "";
  await clientAccess(client, "read", true);
  const row = await database().prepare("SELECT image FROM workspace_brands WHERE client_id=?").bind(client).first<{ image: string }>();
  if (!row) throw new HttpError(404, "This workspace has no logo.");
  const [type, data] = row.image.slice("data:".length).split(";base64,");
  return new Response(Uint8Array.from(atob(data), char => char.charCodeAt(0)), {
    headers: { "Content-Type": type, "Cache-Control": "private, max-age=31536000, immutable" },
  });
});
