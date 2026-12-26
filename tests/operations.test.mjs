import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const sqlite=new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
function prepare(sql){let values=[];return {bind(...args){values=args;return this},async first(){return sqlite.prepare(sql).get(...values)||null},async all(){return {results:sqlite.prepare(sql).all(...values),success:true}},async run(){return {success:true,meta:{changes:sqlite.prepare(sql).run(...values).changes}}}};}
const db={prepare,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.all());sqlite.exec('COMMIT');return results}catch(err){sqlite.exec('ROLLBACK');throw err}}};
globalThis.__opsEnv={DB:db,ORBIT_ADMIN_EMAIL:'owner@example.test',...googleEnv};
globalThis.__opsHeaders=new Headers();
const built=await build({stdin:{contents:'export * as admin from "./app/api/admin/route.ts"; export * as whatsapp from "./app/api/whatsapp/route.ts"; export * as routes from "./app/api/operations/route.ts"; export * as intake from "./app/api/intake/[client]/route.ts"; export * as runner from "./app/api/runner/route.ts"; export * as engine from "./lib/workflow-engine.ts";',resolveDir:new URL('..',import.meta.url).pathname},bundle:true,write:false,format:'esm',platform:'node',target:'node24',plugins:[{name:'ops-test-platform',setup(b){b.onResolve({filter:/^(cloudflare:workers|next\/headers|next\/navigation)$/},args=>({path:args.path,namespace:'test-platform'}));b.onLoad({filter:/.*/,namespace:'test-platform'},args=>({contents:args.path==='cloudflare:workers'?'export const env=globalThis.__opsEnv;':args.path==='next/headers'?'export async function headers(){return globalThis.__opsHeaders;}':'export function redirect(){throw new Error("Unexpected API redirect");}',loader:'js'}))}}]});
const {admin,whatsapp,routes,intake,runner,engine}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const auth=(email='owner@example.test',id='owner-id')=>{globalThis.__opsHeaders=signedIn(sqlite,email,id)};
const post=(payload,extra={})=>routes.POST(new Request('https://orbit.example/api/operations',{method:'POST',headers:{'content-type':'application/json',origin:'https://orbit.example',...extra},body:JSON.stringify(payload)}));
const get=client=>routes.GET(new Request('https://orbit.example/api/operations'+(client?'?client='+client:'')));
const reset=()=>{for(const t of ['voice_attempts','voice_calls','voice_campaign_contacts','voice_campaigns','voice_settings','workspace_activity','coaching_messages','coaching_settings','voice_suppression','anonymous_metrics','widget_submissions','widget_events','widget_sessions','widget_visitors','widget_sites','case_consent_events','case_studies','operation_alerts','workflow_jobs','leads','workflows','memberships','onboarding','monthly_reports','feature_requests','clients','rate_limits'])sqlite.exec(`DELETE FROM ${t}`);globalThis.__opsEnv.ORBIT_CONNECTORS_JSON='{}';globalThis.__opsEnv.ORBIT_RESEND_KEY='';globalThis.__opsEnv.ORBIT_EMAIL_FROM='';auth()};
async function create(email='client@example.test'){auth();const id=crypto.randomUUID();const response=await post({action:'createClient',requestId:id,name:'Test client',email});assert.equal(response.status,201);return {id,...await response.json()};}
const input=(overrides={})=>({externalRef:crypto.randomUUID(),name:'Test Contact',email:'contact@example.test',phone:'',brief:'A lead for our workflow pilot.',consentEvidence:'',consentAt:null,...overrides});
async function lead(client,overrides={}){const data=input(overrides);const r=await post({action:'addLead',client,lead:data});assert.equal(r.status,201);return {data,...await r.json()};}
function config(client){globalThis.__opsEnv.ORBIT_CONNECTORS_JSON=JSON.stringify({[client]:{hubspotToken:'provider-secret-test-only',alertEmail:'alerts@example.test',whatsapp:{token:'test-token',phoneId:'123456789',version:'v23.0',template:'pilot_welcome',language:'en'}}});globalThis.__opsEnv.ORBIT_RESEND_KEY='resend-test-only';globalThis.__opsEnv.ORBIT_EMAIL_FROM='ORBIT <alerts@example.test>'}

test('client operations: real handlers, real SQLite, isolated providers',async t=>{
 await t.test('admin dashboard restricts access and manages workspace features and history', async () => {
  reset();
  const url='https://orbit.example/api/admin';
  const dashboard=client=>admin.GET(new Request(url+(client?'?client='+client:'')));
  const change=payload=>admin.POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json',origin:'https://orbit.example'},body:JSON.stringify(payload)}));
  const id=crypto.randomUUID();
  const payload={action:'create',requestId:id,name:'Demo business',email:'client@example.test'};
  auth('client@example.test','member');
  assert.equal((await dashboard()).status,403);
  assert.equal((await change(payload)).status,403);
  auth();
  const created=await change(payload);
  assert.equal(created.status,201);
  const intakeKey=(await created.json()).intakeKey;
  assert.match(intakeKey,/^orb_/);
  const initial=await (await dashboard(id)).json();
  assert.equal(initial.totals.workspaces,1);
  assert.equal(initial.workspaces[0].tracking_enabled,0);
  assert.equal(initial.workspaces[0].calling_enabled,0);
  assert.equal(initial.workspaces[0].whatsapp_enabled,0);
  assert.equal(initial.traffic.length,7);
  assert.equal(initial.activity[0].action,'workspace_created');
  assert.equal(JSON.stringify(initial).includes(intakeKey),false);

  assert.equal((await change({action:'rename',client:id,name:'Renamed business'})).status,200);
  for (const feature of ['tracking','whatsapp','calling']) {
    assert.equal((await change({action:'feature',client:id,feature,enabled:true})).status,200);
  }
  let overview=await (await dashboard(id)).json();
  assert.equal(overview.workspaces[0].name,'Renamed business');
  assert.equal(overview.workspaces[0].tracking_enabled,1);
  assert.equal(overview.workspaces[0].calling_enabled,1);
  assert.equal(overview.workspaces[0].whatsapp_enabled,1);
  assert.equal(overview.totals.whatsapp,1);
  for (const action of ['tracking_enabled','whatsapp_enabled','calling_enabled','workspace_renamed']) {
    assert.ok(overview.activity.some(event=>event.action===action));
  }
  assert.equal((await change({action:'feature',client:id,feature:'calling',enabled:false})).status,200);
  assert.equal(sqlite.prepare('SELECT admin_enabled FROM voice_settings WHERE client_id=?').get(id).admin_enabled,0);
  const offerLimit=()=>sqlite.prepare('SELECT whatsapp_offer_limit AS n FROM clients WHERE id=?').get(id).n;
  for(const limit of [0,1.5,100001,'50'])assert.equal((await change({action:'offerLimit',client:id,limit})).status,400);
  assert.equal(offerLimit(),null);
  auth('client@example.test','member');
  assert.equal((await change({action:'offerLimit',client:id,limit:5000})).status,403);
  auth();
  assert.equal((await change({action:'offerLimit',client:id,limit:5000})).status,200);
  assert.equal(offerLimit(),5000);
  assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM workspace_activity WHERE client_id=? AND action='whatsapp_offers_changed'").get(id).n,1);
  assert.equal((await change({action:'offerLimit',client:id,limit:1000})).status,200);
  assert.equal(offerLimit(),null);
  assert.equal((await change({action:'archive',client:id,name:'Demo business'})).status,409);
  assert.equal((await change({action:'archive',client:id,name:'Renamed business'})).status,200);
  overview=await (await dashboard()).json();
  assert.equal(overview.totals.workspaces,0);
  assert.ok(overview.activity.some(event=>event.action==='workspace_archived'));
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM memberships WHERE client_id=?').get(id).n,1);
  assert.equal(overview.archivedWorkspaces[0].id,id);
  assert.ok(overview.archivedWorkspaces[0].archived_at);
  auth('client@example.test','member');
  assert.equal((await get(id)).status,404);
  assert.equal((await change({action:'restore',client:id})).status,403);
  auth();
  assert.equal((await change({action:'restore',client:id})).status,200);
  assert.equal((await change({action:'restore',client:id})).status,409);
  overview=await (await dashboard()).json();
  assert.equal(overview.totals.workspaces,1);
  assert.equal(overview.archivedWorkspaces.length,0);
  assert.ok(overview.activity.some(event=>event.action==='workspace_restored'));
  assert.equal(overview.workspaces[0].tracking_enabled,1);
  auth('client@example.test','member');
  assert.equal((await get(id)).status,200);
 });
 await t.test('anonymous and cross-site calls cannot create workspaces',async()=>{reset();globalThis.__opsHeaders=new Headers();assert.equal((await get()).status,401);assert.equal((await post({action:'createClient',requestId:crypto.randomUUID(),name:'Test client',email:'x@example.test'})).status,401);auth();assert.equal((await post({action:'createClient',requestId:crypto.randomUUID(),name:'Test client',email:'x@example.test'},{origin:'https://attacker.example'})).status,403);});
 await t.test('membership binds once to stable identity and enforces tenant boundaries',async()=>{reset();const a=await create(),b=await create('other@example.test');const l=await lead(b.id);auth('client@example.test','client-one');assert.equal((await get(a.id)).status,200);assert.equal((await get(b.id)).status,403);assert.equal((await post({action:'updateLead',client:a.id,id:l.id,status:'won',followUpAt:null,responded:true,optOut:false})).status,404);assert.equal(sqlite.prepare('SELECT status FROM leads WHERE id = ?').get(l.id).status,'new');auth('client@example.test','different-identity');assert.equal((await get(a.id)).status,403);auth('changed-address@example.test','client-one');assert.equal((await get(a.id)).status,200);auth();const member=sqlite.prepare('SELECT id FROM memberships WHERE client_id = ?').get(a.id);await post({action:'revokeMember',client:a.id,id:member.id});auth('client@example.test','client-one');assert.equal((await get(a.id)).status,403);});
 await t.test('client admins can manage their team while provider controls remain owner-only',async()=>{reset();const c=await create();auth('client@example.test','member');assert.equal((await post({action:'workflow',client:c.id,template:'crm.sync',enabled:true})).status,403);assert.equal((await post({action:'addMember',client:c.id,email:'teammate@example.test'})).status,200);});
 await t.test('lead intake is idempotent and queues each enabled template once',async()=>{reset();const c=await create();for(const template of ['crm.sync','email.alert'])await post({action:'workflow',client:c.id,template,enabled:true});const l=await lead(c.id);assert.equal((await post({action:'addLead',client:c.id,lead:l.data})).status,201);assert.equal((await post({action:'addLead',client:c.id,lead:{...l.data,name:'Changed Contact'}})).status,409);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM leads').get().n,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM workflow_jobs').get().n,2);assert.equal(sqlite.prepare('SELECT intake_key_hash FROM clients').get().intake_key_hash.includes(c.intakeKey),false);});
 await t.test('missing credentials block runs without issuing a network request or claiming success',async()=>{reset();const c=await create();await post({action:'workflow',client:c.id,template:'crm.sync',enabled:true});await lead(c.id);let calls=0;await engine.processJobs(c.id,async()=>{calls++;throw new Error('Must not send')});assert.equal(calls,0);assert.equal(sqlite.prepare("SELECT status FROM workflow_jobs WHERE action='crm.sync'").get().status,'blocked');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM operation_alerts').get().n,2);});
 await t.test('transient CRM failure retries the same payload and counts one accepted operation',async()=>{reset();const c=await create();config(c.id);await post({action:'workflow',client:c.id,template:'crm.sync',enabled:true});await lead(c.id);await engine.processJobs(c.id,async()=>new Response('{}',{status:503}));const j=sqlite.prepare("SELECT * FROM workflow_jobs WHERE action='crm.sync'").get();assert.equal(j.status,'retry');assert.equal(j.attempts,1);assert.ok(j.next_at>Date.now());sqlite.prepare('UPDATE workflow_jobs SET next_at=0').run();let payload;await engine.processJobs(c.id,async(url,options)=>{assert.equal(url,'https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert');payload=options.body;return Response.json({results:[{id:'crm-contact-1'}]})});assert.equal(payload,j.payload?JSON.stringify(JSON.parse(j.payload).body):'missing');const done=sqlite.prepare('SELECT * FROM workflow_jobs').get();assert.equal(done.status,'succeeded');assert.equal(done.attempts,2);assert.equal(done.provider_id,'crm-contact-1');const r=await engine.reportMetrics(c.id,new Date().toISOString().slice(0,7));assert.equal(r.usage[0].accepted,1);});
 await t.test('concurrent processors cannot send the same job twice',async()=>{reset();const c=await create();config(c.id);await post({action:'workflow',client:c.id,template:'crm.sync',enabled:true});await lead(c.id);let sends=0;const transport=async()=>{sends++;await new Promise(resolve=>setTimeout(resolve,10));return Response.json({results:[{id:'once'}]})};await Promise.all([engine.processJobs(c.id,transport),engine.processJobs(c.id,transport)]);assert.equal(sends,1);});
 await t.test('WhatsApp requires opt-in; an ambiguous send enters review and cannot be retried',async()=>{reset();const c=await create();config(c.id);const noConsent=await lead(c.id);assert.equal((await post({action:'sendWhatsApp',client:c.id,id:noConsent.id,confirm:true})).status,400);const l=await lead(c.id,{phone:'+919876543210',consentAt:Date.now()-1000,consentEvidence:'Explicit opt-in on form reference TEST-01'});await post({action:'sendWhatsApp',client:c.id,id:l.id,confirm:true});let whatsappCalls=0;await engine.processJobs(c.id,async(url)=>{if(url.includes('graph.facebook.com')){whatsappCalls++;throw new Error('timeout after submission')}return Response.json({id:'alert-email'})});const j=sqlite.prepare("SELECT * FROM workflow_jobs WHERE action='whatsapp.template'").get();assert.equal(j.status,'needs_review');assert.equal(whatsappCalls,1);assert.equal((await post({action:'retryJob',client:c.id,id:j.id})).status,409);await engine.processJobs(c.id,async()=>{throw new Error('must not re-send')});assert.equal(whatsappCalls,1);});
 await t.test('WhatsApp totals count accepted messages and stay inside each workspace',async()=>{
  reset();
  const read=client=>whatsapp.GET(new Request('https://orbit.example/api/whatsapp'+(client===undefined?'':'?client='+client)));
  const a=await create(),b=await create('other@example.test');
  const optedIn={consentAt:Date.now()-1000,consentEvidence:'Explicit opt-in on form reference TEST-04'};
  const one=await lead(a.id,{...optedIn,phone:'+919876543210'});
  await lead(a.id,{...optedIn,phone:'+919876543210'});
  await lead(a.id,{phone:'+919876543211'});
  const left=await lead(a.id,{...optedIn,phone:'+919876543212'});
  await lead(a.id,{...optedIn,phone:'+919876543212'});
  await post({action:'updateLead',client:a.id,id:left.id,status:'new',followUpAt:null,responded:false,optOut:true});
  const other=await lead(b.id,{...optedIn,phone:'+919876543213'});
  const now=Date.now(),job=(client,leadId,status,at,action='whatsapp.template')=>sqlite.prepare('INSERT INTO workflow_jobs(id,client_id,lead_id,action,status,next_at,created_at,updated_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),client,leadId,action,status,at,at,at,status==='succeeded'?at:null);
  const chat=(client,leadId,status,direction='outbound')=>sqlite.prepare('INSERT INTO coaching_messages(id,client_id,lead_id,direction,body,status,send_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),client,leadId,direction,'Private text',status,now,now,now);
  job(a.id,one.id,'succeeded',now);job(a.id,one.id,'succeeded',now-40*86400000);job(a.id,one.id,'pending',now);job(a.id,one.id,'needs_review',now);job(a.id,one.id,'succeeded',now,'crm.sync');
  for(const status of ['delivered','simulated','cancelled','failed'])chat(a.id,one.id,status);
  chat(a.id,one.id,'received','inbound');
  sqlite.prepare('INSERT INTO coaching_settings(client_id,is_demo,created_at) VALUES(?,1,?)').run(b.id,now);
  chat(b.id,other.id,'accepted');
  const overview=await (await read()).json();
  const totals={sent:3,month:2,waiting:1,attention:2};
  assert.deepEqual(overview.totals,{...totals,cost:0});
  assert.deepEqual(overview.workspaces.map(w=>[w.id,w.sent]),[[a.id,3],[b.id,0]]);
  auth('client@example.test','client-one');
  assert.equal((await read(a.id)).status,403);
  sqlite.prepare('UPDATE clients SET whatsapp_enabled=1 WHERE id=?').run(a.id);
  const response=await read(a.id),text=await response.text(),mine=JSON.parse(text);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(mine.totals,totals);
  assert.deepEqual(mine.audience,{total:1,statuses:[{status:'new',contacts:1,plusOne:0}],optedOut:1,updatesOnly:0,plusOne:0});
  assert.ok(!text.includes('Private text')&&!text.includes('+9198'));
  assert.equal((await read()).status,403);
  assert.equal((await read(b.id)).status,403);
  assert.equal((await read('invalid')).status,400);
  assert.equal((await read('')).status,400);
  globalThis.__opsHeaders=new Headers();
  assert.equal((await read()).status,401);
  assert.equal((await read(a.id)).status,401);
 });
 await t.test('a phone number is saved without spaces and dashes, and still needs its country code',async()=>{reset();const c=await create();const add=phone=>post({action:'addLead',client:c.id,lead:input({phone})});assert.ok((await add('+1 (628) 555-0132')).ok);assert.equal(sqlite.prepare('SELECT phone FROM leads').get().phone,'+16285550132');const response=await add('628 555 0132');assert.equal(response.status,400);assert.match((await response.json()).error,/international phone number/);});
 await t.test('opt-out before processing prevents an already queued WhatsApp send',async()=>{reset();const c=await create();config(c.id);const l=await lead(c.id,{phone:'+919876543210',consentAt:Date.now()-1000,consentEvidence:'Client form opt-in TEST-02'});await post({action:'sendWhatsApp',client:c.id,id:l.id,confirm:true});await post({action:'updateLead',client:c.id,id:l.id,status:'new',followUpAt:null,responded:false,optOut:true});await engine.processJobs(c.id,async url=>{assert.ok(!url.includes('graph.facebook.com'));return Response.json({id:'alert-email'})});assert.equal(sqlite.prepare("SELECT status FROM workflow_jobs WHERE action='whatsapp.template'").get().status,'blocked');});
 await t.test('expired WhatsApp leases are reviewed instead of automatically resent',async()=>{reset();const c=await create();config(c.id);const l=await lead(c.id,{phone:'+919876543210',consentAt:Date.now()-1000,consentEvidence:'Consent form TEST-03'});await engine.queueJob(c.id,l.id,'whatsapp.template');sqlite.prepare("UPDATE workflow_jobs SET status='processing', lease_until=1, attempts=1").run();await engine.processJobs(c.id,async url=>{assert.ok(!url.includes('graph.facebook.com'));return Response.json({id:'error-alert'})});assert.equal(sqlite.prepare("SELECT status FROM workflow_jobs WHERE action='whatsapp.template'").get().status,'needs_review');});
 await t.test('email retries use a stable idempotency key and stop before provider retention expires',async()=>{reset();const c=await create();config(c.id);await post({action:'workflow',client:c.id,template:'email.alert',enabled:true});await lead(c.id);const keys=[];await engine.processJobs(c.id,async(url,options)=>{keys.push(options.headers['Idempotency-Key']);return new Response('{}',{status:503})});sqlite.prepare('UPDATE workflow_jobs SET next_at=0').run();await engine.processJobs(c.id,async(url,options)=>{keys.push(options.headers['Idempotency-Key']);return new Response('{}',{status:503})});assert.equal(keys[0],keys[1]);sqlite.prepare('UPDATE workflow_jobs SET next_at=0, created_at=?').run(Date.now()-24*3600000);await engine.processJobs(c.id,async()=>{assert.fail('old email must not be resent')});assert.equal(sqlite.prepare('SELECT status FROM workflow_jobs').get().status,'needs_review');});
 await t.test('response tracking records only the first human response and reports null for no samples',async()=>{reset();const c=await create();const l=await lead(c.id);let m=await engine.reportMetrics(c.id,new Date().toISOString().slice(0,7));assert.equal(m.average_response_minutes,null);sqlite.prepare('UPDATE leads SET created_at=? WHERE id=?').run(Date.now()-120000,l.id);await post({action:'updateLead',client:c.id,id:l.id,status:'contacted',followUpAt:null,responded:true,optOut:false});const first=sqlite.prepare('SELECT first_response_at FROM leads').get().first_response_at;await post({action:'updateLead',client:c.id,id:l.id,status:'won',followUpAt:null,responded:true,optOut:false});assert.equal(sqlite.prepare('SELECT first_response_at FROM leads').get().first_response_at,first);m=await engine.reportMetrics(c.id,new Date().toISOString().slice(0,7));assert.equal(m.won,1);assert.equal(m.responded,1);assert.ok(m.average_response_minutes>=2);});
 await t.test('case-study consent requires a client, exact version and reapproval after edits',async()=>{reset();const c=await create();const caseId=crypto.randomUUID();const draft={action:'caseDraft',client:c.id,id:caseId,title:'A measured pilot',text:'Actual pilot evidence will be recorded here with its measurement dates.',expectedHash:null};assert.equal((await post(draft)).status,200);let study=sqlite.prepare('SELECT * FROM case_studies').get();assert.equal((await post({action:'caseConsent',client:c.id,id:caseId,hash:study.content_hash,decision:'approve',confirm:true})).status,403);auth('client@example.test','member');assert.equal((await post({action:'caseConsent',client:c.id,id:caseId,hash:'a'.repeat(64),decision:'approve',confirm:true})).status,409);assert.equal((await post({action:'caseConsent',client:c.id,id:caseId,hash:study.content_hash,decision:'approve',confirm:true})).status,200);assert.equal(sqlite.prepare('SELECT status FROM case_studies').get().status,'approved');assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM case_consent_events').get().n,1);auth();assert.equal((await post({...draft,text:draft.text+' Updated methodology.',expectedHash:study.content_hash})).status,200);study=sqlite.prepare('SELECT * FROM case_studies').get();assert.equal(study.status,'draft');assert.equal(study.approved_hash,null);});
 await t.test('intake validates its workspace key; rotated keys cannot create leads',async()=>{reset();const c=await create();const incoming=(key)=>new Request('https://orbit.example/api/intake/'+c.id,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(input())});assert.equal((await intake.POST(incoming('invalid'),{params:Promise.resolve({client:c.id})})).status,401);assert.equal((await intake.POST(incoming(c.intakeKey),{params:Promise.resolve({client:c.id})})).status,201);await post({action:'rotateKey',client:c.id});assert.equal((await intake.POST(incoming(c.intakeKey),{params:Promise.resolve({client:c.id})})).status,401);});
 await t.test('workspace responses never disclose connector secrets, payload snapshots or intake hashes',async()=>{reset();const c=await create();config(c.id);const response=await get(c.id);assert.equal(response.status,200);const raw=await response.text();for(const secret of ['provider-secret-test-only','resend-test-only','intake_key_hash','claim_token','test-token'])assert.ok(!raw.includes(secret));assert.equal(response.headers.get('cache-control'),'private, no-store');});
 await t.test('recurring reports generate one previous-month snapshot per workspace',async()=>{reset();await create();assert.equal(await engine.recurringReports(),1);assert.equal(await engine.recurringReports(),0);const r=sqlite.prepare('SELECT * FROM monthly_reports').get();assert.equal(JSON.parse(r.metrics).leads,0);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM monthly_reports').get().n,1);});
 await t.test('the runner processes fresh work and holds work that was due over a day ago',async()=>{
  reset();const c=await create();
  await post({action:'workflow',client:c.id,template:'crm.sync',enabled:true});
  const old=await lead(c.id),fresh=await lead(c.id),env=globalThis.__opsEnv,token='runner-test-token-of-at-least-32-characters';
  sqlite.prepare('UPDATE workflow_jobs SET next_at=? WHERE lead_id=?').run(Date.now()-25*3600000,old.id);
  const run=async()=>runner.POST(new Request('https://orbit.example/api/runner',{method:'POST',headers:{authorization:'Bearer '+env.ORBIT_RUNNER_TOKEN}}));
  const job=id=>sqlite.prepare('SELECT id,status,attempts,error_code FROM workflow_jobs WHERE lead_id=?').get(id);
  config(c.id);env.ORBIT_RUNNER_TOKEN=token;
  const send=globalThis.fetch;let sends=0;
  globalThis.fetch=async()=>{sends++;return Response.json({results:[{id:'synthetic'}]});};
  try{
   const response=await run();assert.equal(response.status,200);
   assert.deepEqual((await response.json()).failed,[]);
   assert.equal(sends,1);
   assert.equal(job(fresh.id).status,'succeeded');
   assert.deepEqual([job(old.id).status,job(old.id).attempts,job(old.id).error_code],['blocked',0,'waited_too_long']);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM monthly_reports').get().n,1);
   await run();assert.equal(sends,1);
   auth();assert.equal((await post({action:'retryJob',client:c.id,id:job(old.id).id})).status,200);
   await run();assert.equal(sends,2);assert.equal(job(old.id).status,'succeeded');
  }finally{globalThis.fetch=send;delete env.ORBIT_RUNNER_TOKEN;}
 });
 await t.test('runner requires its secret independently of browser identity',async()=>{reset();assert.equal((await runner.POST(new Request('https://orbit.example/api/runner',{method:'POST'}))).status,401);});
});
