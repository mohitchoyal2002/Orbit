import { database } from "@/db/connection";
import { clientAccess, endpoint, HttpError } from "@/lib/operations-access";
import { openMedia } from "@/lib/whatsapp-meta";

// Types the browser can show safely. Anything else a customer sends is only offered as a download.
const shown = ["image/jpeg", "image/png", "image/webp", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr", "video/mp4", "video/3gpp"];

export const GET = (request: Request) => endpoint(async () => {
  const query = new URL(request.url).searchParams, client = query.get("client") ?? "";
  const { user } = await clientAccess(client);
  const row = await database().prepare("SELECT m.media_id,c.whatsapp_enabled FROM whatsapp_messages m JOIN clients c ON c.id=m.client_id WHERE m.id=? AND m.client_id=? AND m.media_id IS NOT NULL")
    .bind(query.get("message") ?? "", client).first<{ media_id: string; whatsapp_enabled: number }>();
  if (!row || (!row.whatsapp_enabled && !user.owner)) throw new HttpError(404, "File unavailable.");
  const file = await openMedia(client, row.media_id), safe = shown.includes(file.type);
  return new Response(file.body, { headers: {
    "Content-Type": safe ? file.type : "application/octet-stream", "Content-Disposition": safe ? "inline" : "attachment",
    "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
  } });
});
