import { database } from "@/db/connection";
import { hashValue } from "./enquiries";

export const PRIDE_CLIENT = "63581f54-3cfe-4946-b175-cab8c9af0ec7";
export const PRIDE_SITE = "0d64c4d5-e1d3-49ed-a86d-afb2dc6b8c97";
export const PRIDE_NAME = "Pride Ecotech";
export const PRIDE_CONTEXT = "Pride Ecotech is the solar business in Indore being onboarded using the supplied Pride Eco Trade LLP listing. It helps residential and commercial customers evaluate solar installations and solar equipment requirements. The supplied public listing gives the address as 25, Sarvsuvidha Nagar, behind Aadarsh Shishu Vihar, Indore, Madhya Pradesh 452016, and phone +919755958924. Ask a human to confirm prices, subsidies, component availability, warranties, financing, distributor credentials and installation dates. Never promise savings, subsidy eligibility or a confirmed site visit.";
export const PRIDE_ROLE = "Politely follow up a solar enquiry in Hindi or the contact's preferred language. Introduce yourself as Pride Ecotech's AI assistant and disclose stored written notes. Ask whether now is a good time. For customers, collect property type, location, approximate electricity bill, rooftop availability, desired timeline and preferred time for a human callback. For vendor contacts, explain the stated business purpose, ask about product category, supply coverage and the relevant decision maker; do not pretend they submitted an enquiry. Save questions and interested, not-interested, callback or human-handover outcomes. Respect requests to stop immediately. A human confirms quotations, specifications and appointments.";

// Fixed onboarding configuration, separate from immutable schema migrations.
// No client account is guessed or granted access. The platform owner adds the first admin.
export async function ensurePrideWorkspace() {
  const db=database(),now=Date.now();
  await db.batch([
    db.prepare("INSERT INTO clients(id,name,intake_key_hash,created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(PRIDE_CLIENT,PRIDE_NAME,await hashValue(crypto.randomUUID()+crypto.randomUUID()),now),
    ...["crm.sync","email.alert"].map(template=>db.prepare("INSERT INTO workflows(id,client_id,template) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${PRIDE_CLIENT}:${template}`,PRIDE_CLIENT,template)),
    db.prepare("INSERT INTO voice_settings(client_id,admin_enabled,client_enabled,test_mode,business_name,business_context,role_context,updated_at,updated_by) VALUES(?,1,0,0,?,?,?,?,?) ON CONFLICT(client_id) DO NOTHING").bind(PRIDE_CLIENT,PRIDE_NAME,PRIDE_CONTEXT,PRIDE_ROLE,now,"owner-onboarding"),
    db.prepare("INSERT INTO widget_sites(id,client_id,name,origins,privacy_url,courses,color,retention_days,created_at,updated_at) VALUES(?,?,?,?,?,?,?,90,?,?) ON CONFLICT(id) DO NOTHING").bind(PRIDE_SITE,PRIDE_CLIENT,"Pride Ecotech website",JSON.stringify(["https://www.orbitflow.work","https://orbitflow.work","https://orbit-automation-studio.mohitchoyal2002.chatgpt.site"]),"https://www.orbitflow.work/pride-ecotech/privacy","[]","#d7ed72",now,now),
  ]);
  return PRIDE_CLIENT;
}
