import { z } from "zod";
import { database,runtimeConfig } from "@/db/connection";
import { body,endpoint,HttpError,reply } from "@/lib/operations-access";
import { hashValue } from "@/lib/enquiries";
import { PRIDE_CLIENT,PRIDE_SITE,ensurePrideWorkspace } from "@/lib/pride";
import { addLead,leadInput } from "@/lib/workflow-engine";
import { CALL_NOTICE } from "@/lib/voice-shared";

const metrics=["page_view","scroll_50","scroll_90","services_view","enquiry_open","enquiry_sent","phone_click"] as const;
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("metric"),event:z.enum(metrics)}).strict(),
  z.object({action:z.literal("enquiry"),requestId:z.string().uuid(),name:z.string().trim().min(2).max(100),phone:z.string().max(30),email:z.union([z.string().trim().email().max(254),z.literal("")]),kind:z.enum(["Residential solar","Commercial solar","Equipment / vendor"]),city:z.string().trim().min(2).max(100),message:z.string().trim().min(10).max(2000),callPermission:z.boolean(),contactPermission:z.literal(true),website:z.string().max(200),startedAt:z.number().int().positive()}).strict(),
]);

export const POST=(request:Request)=>endpoint(async()=>{
  const data=await body(request,schema,12000),db=database(),now=Date.now();await ensurePrideWorkspace();
  const workspace = await db.prepare("SELECT active,tracking_enabled FROM clients WHERE id=?")
    .bind(PRIDE_CLIENT).first<{active:number;tracking_enabled:number}>();
  if (!workspace?.active) throw new HttpError(404,"This workspace is unavailable.");
  // Temporary abuse control is separate from analytics. No network address is
  // retained in the anonymous metrics table or linked to submitted contacts.
  const salt=runtimeConfig().ORBIT_RATE_LIMIT_SALT;if(!salt)throw new HttpError(503,"Enquiries are temporarily unavailable.");
  const bucket=Math.floor(now/3600000),key="pride-limit:"+await hashValue(salt+":"+(request.headers.get("cf-connecting-ip")||"unknown")+":"+bucket);
  const limit=await db.prepare("INSERT INTO rate_limits(key,hits,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits").bind(key,(bucket+1)*3600000).first<{hits:number}>();
  if((limit?.hits||0)>120)throw new HttpError(429,"Please wait before trying again.");
  await db.prepare("DELETE FROM rate_limits WHERE expires_at<? AND key LIKE 'pride-limit:%'").bind(now).run();
  if(data.action==="metric"){
    if(!workspace.tracking_enabled||request.headers.get("sec-gpc")==="1"||request.headers.get("dnt")==="1")return reply({ok:true});
    await db.prepare("INSERT INTO anonymous_metrics(client_id,day,event,count) VALUES(?,?,?,1) ON CONFLICT(client_id,day,event) DO UPDATE SET count=count+1").bind(PRIDE_CLIENT,new Date(now).toISOString().slice(0,10),data.event).run();
    await db.prepare("DELETE FROM anonymous_metrics WHERE client_id=? AND day<?").bind(PRIDE_CLIENT,new Date(now-90*86400000).toISOString().slice(0,10)).run();
    return reply({ok:true});
  }
  if(data.website||data.startedAt>now||now-data.startedAt<1500)throw new HttpError(400,"Please complete the form and try again.");
  const digest=await hashValue(JSON.stringify(data));
  const submission=await db.prepare("SELECT payload_hash FROM widget_submissions WHERE id=? AND site_id=?").bind(data.requestId,PRIDE_SITE).first<{payload_hash:string}>();
  if(submission){
    if(submission.payload_hash!==digest)throw new HttpError(409,"This enquiry reference already contains different details.");
    return reply({ok:true,reference:data.requestId.slice(0,8).toUpperCase()},201);
  }
  const previous=await db.prepare("SELECT call_consent_at FROM leads WHERE client_id=? AND external_ref=?").bind(PRIDE_CLIENT,"pride-web:"+data.requestId).first<{call_consent_at:number|null}>();
  let phone=data.phone.replace(/[\s()\-]/g,"");if(/^\d{10}$/.test(phone))phone="+91"+phone;
  const parsed=leadInput.safeParse({externalRef:"pride-web:"+data.requestId,name:data.name,phone,email:data.email,brief:`${data.kind}. Location: ${data.city}. ${data.message}`,callConsentAt:data.callPermission?(previous?.call_consent_at??now):null,callConsentEvidence:data.callPermission?`Pride website form ${data.requestId}: ${CALL_NOTICE}`:""});
  if(!parsed.success)throw new HttpError(400,parsed.error.issues[0].message);
  const lead=await addLead(PRIDE_CLIENT,parsed.data);
  await db.prepare("INSERT INTO widget_submissions(id,site_id,lead_id,payload_hash,course,origin,contact_consent_at,consent_version,consent_text,created_at) VALUES(?,?,?,?,?,?,?,'pride-2026-10-v1',?,?) ON CONFLICT(id) DO NOTHING").bind(data.requestId,PRIDE_SITE,lead.id,digest,data.kind,new URL(request.url).origin,now,"I request Pride Ecotech to contact me about my solar enquiry.",now).run();
  const saved=await db.prepare("SELECT payload_hash FROM widget_submissions WHERE id=? AND site_id=?").bind(data.requestId,PRIDE_SITE).first<{payload_hash:string}>();
  if(saved?.payload_hash!==digest)throw new HttpError(409,"This enquiry reference already contains different details.");
  const response=reply({ok:true,reference:data.requestId.slice(0,8).toUpperCase()},201);
  if(data.callPermission)response.headers.set("X-Orbit-Drain-Calls",PRIDE_CLIENT);
  return response;
});
