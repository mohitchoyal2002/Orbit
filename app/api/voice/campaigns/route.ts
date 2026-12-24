import { z } from "zod";
import { database } from "@/db/connection";
import { body,clientAccess,endpoint,HttpError,reply } from "@/lib/operations-access";
import { importCampaign,setCampaignStatus } from "@/lib/voice-campaigns";
import { getVoiceSettings } from "@/lib/voice";
import { parseVoiceCsv } from "@/lib/voice-csv";

export const GET=(request:Request)=>endpoint(async()=>{
  const url=new URL(request.url),client=url.searchParams.get("client")||"",access=await clientAccess(client),db=database();
  if (!access.user.owner && !(await getVoiceSettings(client)).admin_enabled) throw new HttpError(403,"AI calling is disabled for this workspace.");
  const id=url.searchParams.get("campaign"),page=Number(url.searchParams.get("page")||0);
  if(!Number.isInteger(page)||page<0||page>10)throw new HttpError(400,"Invalid contact page.");
  const campaigns=await db.prepare(`SELECT c.id,c.name,c.status,c.created_at,COUNT(x.id) AS contacts,
    COALESCE(SUM(v.status='completed'),0) AS completed,COALESCE(SUM(v.status IN('queued','dispatching','awaiting_result')),0) AS waiting,
    COALESCE(SUM(x.status='skipped'),0) AS skipped FROM voice_campaigns c LEFT JOIN voice_campaign_contacts x ON x.campaign_id=c.id AND x.client_id=c.client_id
    LEFT JOIN voice_calls v ON v.id=x.call_id AND v.client_id=c.client_id AND v.campaign_id=c.id
    WHERE c.client_id=? GROUP BY c.id ORDER BY c.created_at DESC LIMIT 50`).bind(client).all();
  if(id&&!await db.prepare("SELECT id FROM voice_campaigns WHERE id=? AND client_id=?").bind(id,client).first())throw new HttpError(404,"Campaign unavailable.");
  const contacts=id?await db.prepare(`SELECT x.id,x.contact_type,x.company,x.city,x.reason,l.name,l.phone,l.email,l.call_consent_at,
    COALESCE(v.status,x.status) AS status,v.outcome,v.id AS call_id FROM voice_campaign_contacts x JOIN leads l ON l.id=x.lead_id AND l.client_id=x.client_id
    LEFT JOIN voice_calls v ON v.id=x.call_id AND v.client_id=x.client_id AND v.campaign_id=x.campaign_id
    WHERE x.campaign_id=? AND x.client_id=? ORDER BY x.rowid LIMIT 51 OFFSET ?`).bind(id,client,page*50).all():{results:[]};
  return reply({role:access.role,campaigns:campaigns.results,contacts:contacts.results.slice(0,50),hasMore:contacts.results.length>50,page});
});
const client=z.string().uuid(),id=z.string().uuid(),csv=z.string().min(1).max(512000);
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("preview"),client,csv}).strict(),
  z.object({action:z.literal("import"),client,id,name:z.string().trim().min(2).max(120),csv}).strict(),
  z.object({action:z.literal("status"),client,id,running:z.boolean()}).strict(),
]);
export const POST=(request:Request)=>endpoint(async()=>{
  const data=await body(request,schema,650000),access=await clientAccess(data.client,"operate");
  if (!(await getVoiceSettings(data.client)).admin_enabled) throw new HttpError(403,"AI calling is disabled for this workspace.");
  if(data.action==="preview"){
    try{return reply(parseVoiceCsv(data.csv));}catch(error){throw new HttpError(400,error instanceof Error?error.message:"Invalid CSV.");}
  }
  if(data.action==="import")return reply(await importCampaign(data.client,data.id,data.name,data.csv,access.user.id),201);
  const response=reply(await setCampaignStatus(data.client,data.id,data.running));
  if(data.running)response.headers.set("X-Orbit-Drain-Calls",data.client);
  return response;
});
