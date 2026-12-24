import { database } from "@/db/connection";
import { hashValue } from "./enquiries";
import { HttpError } from "./operations-access";
import { parseVoiceCsv } from "./voice-csv";
import { getVoiceSettings,isDemoClient } from "./voice";
import { resolveVoiceConnector } from "./voice-hybrid";
import { nextCallTime } from "./voice-shared";

export async function importCampaign(client:string,id:string,name:string,csv:string,actor:string,now=Date.now()){
  let preview;try{preview=parseVoiceCsv(csv,now);}catch(error){throw new HttpError(400,error instanceof Error?error.message:"Invalid CSV.");}
  if(preview.errors.length)throw new HttpError(400,`Row ${preview.errors[0].row}: ${preview.errors[0].message}`);
  if(!preview.contacts.length)throw new HttpError(400,"No valid contacts to import.");
  const db=database(),digest=await hashValue(JSON.stringify({name,contacts:preview.contacts}));
  const old=await db.prepare("SELECT content_hash,status FROM voice_campaigns WHERE id=? AND client_id=?").bind(id,client).first<{content_hash:string;status:string}>();
  if(old&&old.content_hash!==digest)throw new HttpError(409,"This import reference was already used for different data.");
  if(old&&old.status!=="importing")return {id,duplicate:true};
  // Bounded lookups and JSON inserts avoid one D1 subrequest per uploaded row.
  const existingContacts=new Map<string,string>();
  for(let i=0;i<preview.contacts.length;i+=80){
    const phones=preview.contacts.slice(i,i+80).map(c=>c.phone);
    const rows=await db.prepare(`SELECT id,phone FROM leads WHERE client_id=? AND phone IN (${phones.map(()=>"?").join(",")}) ORDER BY opted_out_at IS NOT NULL DESC,created_at DESC`).bind(client,...phones).all<{id:string;phone:string}>();
    for(const row of rows.results)if(!existingContacts.has(row.phone))existingContacts.set(row.phone,row.id);
  }
  const leads:Record<string,unknown>[]=[],contacts:Record<string,unknown>[]=[];
  for(const c of preview.contacts){
    const lead=await hashValue(`${client}:csv-contact:${c.phone}`),ref=`csv-contact:${c.phone}`;
    const existing=existingContacts.get(c.phone),leadId=existing||lead;
    if(!existing)leads.push({id:lead,externalRef:ref,payloadHash:await hashValue(JSON.stringify(c)),name:c.name,email:c.email,phone:c.phone,brief:JSON.stringify({contactType:c.contactType,company:c.company,city:c.city,notes:c.notes}),callConsentAt:c.callConsentAt,callConsentEvidence:c.callConsentEvidence});
    // Existing consent or suppression is never overwritten by a file upload.
    contacts.push({id:await hashValue(`${id}:${c.phone}`),leadId,contactType:c.contactType,company:c.company,city:c.city,callId:await hashValue(`voice:${client}:${c.phone}`),reason:existing?"existing_contact":c.callConsentAt?null:"permission_missing"});
  }
  await db.prepare("INSERT INTO voice_campaigns(id,client_id,name,content_hash,created_by,created_at,updated_at,status) VALUES(?,?,?,?,?,?,?,'importing') ON CONFLICT(id) DO NOTHING").bind(id,client,name,digest,actor,now,now).run();
  if(!await db.prepare("SELECT id FROM voice_campaigns WHERE id=? AND client_id=? AND content_hash=?").bind(id,client,digest).first())throw new HttpError(409,"This import reference belongs to another workspace.");
  // Contacts and draft status commit together; retrying the same ID is safe.
  await db.batch([
    db.prepare(`INSERT INTO leads(id,client_id,external_ref,payload_hash,name,email,phone,brief,call_consent_at,call_consent_evidence,created_at,updated_at)
      SELECT json_extract(value,'$.id'),?,json_extract(value,'$.externalRef'),json_extract(value,'$.payloadHash'),json_extract(value,'$.name'),json_extract(value,'$.email'),json_extract(value,'$.phone'),json_extract(value,'$.brief'),json_extract(value,'$.callConsentAt'),json_extract(value,'$.callConsentEvidence'),?,? FROM json_each(?) WHERE 1
      ON CONFLICT(client_id,external_ref) DO NOTHING`).bind(client,now,now,JSON.stringify(leads)),
    db.prepare(`INSERT INTO voice_campaign_contacts(id,campaign_id,client_id,lead_id,contact_type,company,city,call_id,status,reason)
      SELECT json_extract(value,'$.id'),?,?,json_extract(value,'$.leadId'),json_extract(value,'$.contactType'),json_extract(value,'$.company'),json_extract(value,'$.city'),json_extract(value,'$.callId'),'saved',json_extract(value,'$.reason') FROM json_each(?) WHERE 1
      ON CONFLICT(id) DO NOTHING`).bind(id,client,JSON.stringify(contacts)),
    db.prepare("UPDATE voice_campaigns SET status='draft',updated_at=? WHERE id=? AND client_id=? AND status='importing'").bind(now,id,client),
  ]);
  return {id,imported:preview.contacts.length,duplicates:preview.duplicates};
}

export async function setCampaignStatus(client:string,id:string,running:boolean,now=Date.now()){
  const db=database(),campaign=await db.prepare("SELECT id,status FROM voice_campaigns WHERE id=? AND client_id=?").bind(id,client).first<{id:string;status:string}>();
  if(!campaign)throw new HttpError(404,"Campaign unavailable.");
  if(campaign.status==="importing")throw new HttpError(409,"Finish importing this file before starting calls.");
  const cfg=await getVoiceSettings(client);
  if(running&&(!cfg.admin_enabled||!cfg.client_enabled||cfg.test_mode||!resolveVoiceConnector(client,cfg.language)||await isDemoClient(client)||!cfg.business_context||!cfg.role_context))throw new HttpError(409,"Complete the calling connection and enable calling before starting this campaign.");
  if(running){
    await db.batch([
      db.prepare(`INSERT INTO voice_calls(id,client_id,lead_id,phone,campaign_id,status,next_at,expires_at,created_at,updated_at)
        SELECT x.call_id,x.client_id,l.id,l.phone,x.campaign_id,'queued',?,MIN(?+2592000000,l.call_consent_at+2592000000),?,?
        FROM voice_campaign_contacts x JOIN leads l ON l.id=x.lead_id AND l.client_id=x.client_id
        WHERE x.campaign_id=? AND x.client_id=? AND l.call_consent_at>=? AND l.call_consent_at<=?
        AND LENGTH(l.call_consent_evidence)>=15 AND l.opted_out_at IS NULL AND l.status NOT IN('won','lost')
        AND NOT EXISTS(SELECT 1 FROM voice_suppression s WHERE s.client_id=x.client_id AND s.phone=l.phone)
        ON CONFLICT(client_id,phone) DO NOTHING`).bind(nextCallTime(now,cfg.start_hour,cfg.end_hour),now,now,now,id,client,now-30*86400000,now),
      db.prepare(`UPDATE voice_campaign_contacts SET status=CASE WHEN EXISTS(SELECT 1 FROM voice_calls v WHERE v.id=voice_campaign_contacts.call_id AND v.client_id=? AND v.campaign_id=?) THEN 'queued' ELSE 'skipped' END,
        reason=CASE WHEN EXISTS(SELECT 1 FROM voice_calls v WHERE v.id=voice_campaign_contacts.call_id AND v.client_id=? AND v.campaign_id=?) THEN NULL
          WHEN EXISTS(SELECT 1 FROM leads l WHERE l.id=voice_campaign_contacts.lead_id AND l.opted_out_at IS NOT NULL) OR EXISTS(SELECT 1 FROM leads l JOIN voice_suppression s ON s.client_id=l.client_id AND s.phone=l.phone WHERE l.id=voice_campaign_contacts.lead_id) THEN 'do_not_call'
          WHEN EXISTS(SELECT 1 FROM leads l WHERE l.id=voice_campaign_contacts.lead_id AND (l.call_consent_at IS NULL OR LENGTH(l.call_consent_evidence)<15)) THEN 'permission_missing'
          WHEN EXISTS(SELECT 1 FROM leads l WHERE l.id=voice_campaign_contacts.lead_id AND (l.call_consent_at<? OR l.call_consent_at>?)) THEN 'permission_expired'
          WHEN EXISTS(SELECT 1 FROM leads l WHERE l.id=voice_campaign_contacts.lead_id AND l.status IN('won','lost')) THEN 'contact_closed'
          WHEN EXISTS(SELECT 1 FROM voice_calls v WHERE v.id=voice_campaign_contacts.call_id AND v.client_id=voice_campaign_contacts.client_id) THEN 'already_in_call_history'
          ELSE 'contact_unavailable' END
        WHERE campaign_id=? AND client_id=?`).bind(client,id,client,id,now-30*86400000,now,id,client),
      db.prepare("UPDATE voice_campaigns SET status='running',updated_at=? WHERE id=? AND client_id=?").bind(now,id,client),
    ]);
  }else await db.prepare("UPDATE voice_campaigns SET status='paused',updated_at=? WHERE id=? AND client_id=?").bind(now,id,client).run();
  return {ok:true};
}
