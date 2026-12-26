import { z } from "zod";
import { database } from "@/db/connection";
import { body, clientAccess, endpoint, HttpError, ownerAccess, reply } from "@/lib/operations-access";
import { leadStatuses } from "@/lib/operations-shared";
import { phoneFrom } from "@/lib/phone";
import { COUNTRY_HEADER } from "@/lib/site-domains";
import { whatsAppOverview, workspaceWhatsApp } from "@/lib/whatsapp";
import { changeCampaign, findPeople, listChats, markRead, openChat, readThread, sendReply, sendTemplate, startCampaign } from "@/lib/whatsapp-messages";
import { connectWhatsApp, createTemplate, deleteTemplate, disconnectWhatsApp, refreshAccount, registerNumber, syncTemplates } from "@/lib/whatsapp-meta";
import { REPLY_LIMIT, templateLanguages } from "@/lib/whatsapp-shared";

async function access(client: string, change = false, admin = false) {
  const { user } = await clientAccess(client, admin ? "admin" : change ? "operate" : "read");
  if (user.owner && !change) return user;
  if (!await database().prepare("SELECT id FROM clients WHERE id=? AND whatsapp_enabled=1").bind(client).first()) {
    throw new HttpError(403, user.owner ? "Turn on WhatsApp for this workspace in the admin dashboard first." : "WhatsApp marketing is disabled for this workspace.");
  }
  return user;
}

export const GET = (request: Request) => endpoint(async () => {
  const query = new URL(request.url).searchParams, client = query.get("client");
  if (client === null) {
    await ownerAccess();
    return reply(await whatsAppOverview());
  }
  const user = await access(client), search = (query.get("q") ?? "").trim().slice(0, 60);
  if (query.get("view") === "people") return reply({ people: await findPeople(client, search) });
  if (query.get("view") === "chats") {
    const contact = query.get("contact"), db = await Promise.all([listChats(client, search), contact ? readThread(client, contact) : null]);
    return reply({ chats: db[0], thread: db[1] });
  }
  const data = await workspaceWhatsApp(client);
  // Clients cannot fix the server settings, so they only learn that connecting is not open yet.
  return reply(user.owner ? data : { ...data, setup: { ...data.setup, missing: [] } });
});

const client = z.string().max(36), id = z.string().min(1).max(100), requestId = z.string().uuid(), metaId = z.string().regex(/^\d{5,25}$/);
const line = (max: number) => z.string().trim().max(max).refine(value => !/[\r\n\t]/.test(value), "Use a single line of text here.");
const values = z.record(z.string().regex(/^([a-z_]{1,30}|\d{1,2})$/), z.string().trim().max(200, "Keep each blank under 200 characters."));
const button = (country: string | null) => z.object({ type: z.enum(["website", "call", "reply"]), text: line(25).refine(value => value.length > 0, "Add text for each button."), value: z.string().trim().max(2000) }).strict().transform((item, context) => {
  if (item.type === "reply") return { ...item, value: "" };
  if (item.type === "call") {
    const phone = phoneFrom(country).safeParse(item.value);
    if (!phone.success) { context.addIssue({ code: "custom", message: phone.error.issues[0].message }); return z.NEVER; }
    return { ...item, value: phone.data };
  }
  if (!/^https?:\/\/[^\s{}]+\.[^\s{}]+$/i.test(item.value)) { context.addIssue({ code: "custom", message: "Enter the full website address, such as https://example.com." }); return z.NEVER; }
  return item;
});
const schema = (country: string | null) => z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), client, code: z.string().min(10).max(4000), wabaId: metaId, phoneId: metaId.optional() }).strict(),
  z.object({ action: z.literal("register"), client, pin: z.string().regex(/^\d{6}$/, "Enter the 6-digit PIN.").optional() }).strict(),
  z.object({ action: z.literal("refresh"), client }).strict(),
  z.object({ action: z.literal("disconnect"), client }).strict(),
  z.object({ action: z.literal("syncTemplates"), client }).strict(),
  z.object({
    action: z.literal("createTemplate"), client, title: line(60).refine(value => value.length > 1, "Give the template a name."), category: z.enum(["MARKETING", "UTILITY"]),
    language: z.enum(templateLanguages.map(item => item.code) as [string, ...string[]]), header: line(60).refine(value => !/[{}*_~]/.test(value), "Use plain text in the heading."),
    body: z.string().max(4000), examples: values, buttons: z.array(button(country)).max(3),
  }).strict(),
  z.object({ action: z.literal("deleteTemplate"), client, id }).strict(),
  z.object({ action: z.literal("openChat"), client, lead: id }).strict(),
  z.object({ action: z.literal("read"), client, contact: id }).strict(),
  z.object({ action: z.literal("reply"), client, contact: id, requestId, text: z.string().trim().min(1, "Write a message first.").max(REPLY_LIMIT) }).strict(),
  z.object({ action: z.literal("sendTemplate"), client, contact: id, requestId, template: id, values }).strict(),
  z.object({ action: z.literal("campaign"), client, requestId, template: id, audience: z.enum(["all", ...leadStatuses]), values }).strict(),
  z.object({ action: z.literal("changeCampaign"), client, id, change: z.enum(["pause", "resume", "cancel"]) }).strict(),
  // Changes nothing itself: the Worker sends the next few queued messages after every successful request.
  z.object({ action: z.literal("continue"), client }).strict(),
]);

export const POST = (request: Request) => endpoint(async () => {
  const data = await body(request, schema(request.headers.get(COUNTRY_HEADER)), 24000), user = await access(data.client, true, ["connect","register","disconnect","refresh","syncTemplates","createTemplate","deleteTemplate"].includes(data.action));
  switch (data.action) {
    case "connect": await connectWhatsApp(data.client, user.id, data); break;
    case "register": await registerNumber(data.client, data.pin); await syncTemplates(data.client); break;
    case "refresh": await refreshAccount(data.client); break;
    case "disconnect": await disconnectWhatsApp(data.client); break;
    case "syncTemplates": await syncTemplates(data.client); break;
    case "createTemplate": return reply({ ok: true, id: await createTemplate(data.client, data) }, 201);
    case "deleteTemplate": await deleteTemplate(data.client, data.id); break;
    case "openChat": return reply({ ok: true, contact: await openChat(data.client, data.lead) });
    case "read": await markRead(data.client, data.contact); break;
    case "reply": return reply({ ok: true, ...await sendReply(data.client, data) });
    case "sendTemplate": return reply({ ok: true, ...await sendTemplate(data.client, data) });
    case "campaign": return reply({ ok: true, id: await startCampaign(data.client, user.id, data) }, 201);
    case "changeCampaign": await changeCampaign(data.client, data.id, data.change); break;
  }
  return reply({ ok: true });
});
