import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {build} from 'esbuild';
import {googleEnv,signedIn} from './google-session.mjs';

const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
function prepare(query){let values=[];return{bind(...v){values=v;return this},async first(){return sql.prepare(query).get(...values)||null},async all(){return{results:sql.prepare(query).all(...values),success:true}},async run(){return{meta:{changes:sql.prepare(query).run(...values).changes},success:true}}}}
const db={prepare,async batch(rows){sql.exec('BEGIN');try{const out=[];for(const row of rows)out.push(await row.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
globalThis.__widgetEnv={DB:db,...googleEnv,ORBIT_RATE_LIMIT_SALT:'test-salt-32-characters-not-production',ORBIT_ADMIN_EMAIL:'owner@gmail.com'};
globalThis.__widgetHeaders=new Headers();
const result=await build({stdin:{contents:'export * as widget from "./lib/widget.ts";export { workspaceDashboard } from "./lib/workspaces.ts";export * as tracking from "./app/api/tracking/route.ts";export * as shared from "./lib/widget-shared.ts";export * as google from "./lib/google-auth.ts";export * as paths from "./lib/auth-paths.ts";export * as access from "./lib/operations-access.ts";',resolveDir:new URL('..',import.meta.url).pathname},bundle:true,write:false,format:'esm',platform:'node',target:'node24',plugins:[{name:'test-platform',setup(b){b.onResolve({filter:/^(cloudflare:workers|next\/headers|next\/navigation)$/},a=>({path:a.path,namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:a.path==='cloudflare:workers'?'export const env=globalThis.__widgetEnv;':a.path==='next/headers'?'export async function headers(){return globalThis.__widgetHeaders}':'export function redirect(){throw Error("Unexpected redirect")}',loader:'js'}))}}]});
const {widget,tracking,shared,google,paths,access,workspaceDashboard}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const origin='https://coaching.example',api='https://www.orbitflow.work',admin='https://admin.orbitflow.work';
function seed(){const client=crypto.randomUUID(),site=crypto.randomUUID(),now=Date.now();sql.prepare('INSERT INTO clients(id,name,intake_key_hash,created_at) VALUES(?,?,?,?)').run(client,'Coaching','none',now);sql.prepare('INSERT INTO coaching_settings(client_id,is_demo,created_at) VALUES(?,1,?)').run(client,now);sql.prepare('INSERT INTO widget_sites(id,client_id,name,origins,privacy_url,courses,color,enabled,retention_days,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,30,?,?)').run(site,client,'Coaching widget',JSON.stringify([origin]),origin+'/privacy',JSON.stringify(shared.defaultWidgetCourses),'#fa783c',now,now);return{client,site};}
const post=(site,data,o=origin)=>widget.handleWidget(new Request(api+'/api/widget/'+site,{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(data)}),site);
const consent=(key=crypto.randomUUID())=>({action:'consent',analytics:true,version:shared.WIDGET_CONSENT_VERSION,visitorKey:key,sessionId:crypto.randomUUID(),attribution:{source:'demo',campaign:'summer',referrer:'google.com'},device:'desktop'});
const event=(more={})=>({id:crypto.randomUUID(),type:'page_view',path:'/courses/mern?email=hidden@example.test',at:Date.now(),properties:{},...more});
const enquiry=(more={})=>({action:'lead',requestId:crypto.randomUUID(),name:'Demo Student',phone:'9876543210',email:'',course:'mern',contactConsent:true,whatsappConsent:false,version:shared.WIDGET_CONSENT_VERSION,startedAt:Date.now()-5000,website:'',...more});
const login=(email='owner@gmail.com',id='owner')=>globalThis.__widgetHeaders=signedIn(sql,email,id);
const report=(site,query='')=>tracking.GET(new Request(admin+'/api/tracking?site='+site+query));

test('widget captures only consented activity and isolates each coaching site',async t=>{
 await t.test('public configuration never allows a foreign origin and events need consent',async()=>{const {site}=seed();assert.equal((await post(site,consent(),'https://evil.example')).status,403);assert.equal((await post(site,{action:'events',token:'fake',events:[event()]})).status,401);assert.equal((await post(site,{...consent(),analytics:false})).status,400);assert.equal(sql.prepare('SELECT COUNT(*) n FROM widget_events').get().n,0);});
 await t.test('events deduplicate, redact URL data and reject unapproved event properties',async()=>{const {site}=seed(),c=consent(),r=await post(site,c);assert.equal(r.status,200);const {token}=await r.json(),e=event();const payload={action:'events',token,events:[e]};assert.equal((await post(site,payload)).status,200);assert.equal((await (await post(site,payload)).json()).accepted,0);const saved=sql.prepare('SELECT * FROM widget_events WHERE site_id=?').get(site);assert.equal(saved.path,'/courses/mern');assert.equal((await post(site,{...payload,events:[event({properties:{email:'secret@test.com'}})]})).status,400);assert.equal((await post(site,{...payload,events:[event({path:'/account/details'})]})).status,200);assert.equal(sql.prepare('SELECT COUNT(*) n FROM widget_events WHERE site_id=?').get(site).n,1);const b=seed();assert.equal((await post(b.site,payload)).status,401);});
 await t.test('workspace traffic counts consented views and disabling tracking preserves intake',async()=>{
  const {site,client}=seed();
  const accepted=await post(site,consent());
  const {token}=await accepted.json();
  assert.equal((await post(site,{action:'events',token,events:[event()]})).status,200);
  const snapshot=await workspaceDashboard(client);
  assert.equal(snapshot.pageViews,1);
  assert.equal(snapshot.activeVisitors,1);
  sql.prepare('UPDATE clients SET tracking_enabled=0 WHERE id=?').run(client);
  assert.equal((await post(site,consent())).status,403);
  assert.equal((await post(site,{action:'events',token,events:[event()]})).status,403);
  assert.equal((await post(site,enquiry({token}))).status,201);
  const updated=await workspaceDashboard(client);
  assert.equal(updated.pageViews,1);
  assert.equal(updated.activeVisitors,0);
  assert.equal(sql.prepare('SELECT visitor_id FROM widget_submissions WHERE site_id=?').get(site).visitor_id,null);
 });
 await t.test('phone-only enquiry works without analytics; retry creates one lead and no outgoing messages',async()=>{const {site,client}=seed(),e=enquiry();assert.equal((await post(site,{...e,contactConsent:false})).status,400);assert.equal((await post(site,e)).status,201);assert.equal((await post(site,e)).status,200);assert.equal((await post(site,{...e,name:'Changed'})).status,409);assert.equal(sql.prepare('SELECT COUNT(*) n FROM leads WHERE client_id=?').get(client).n,1);assert.equal(sql.prepare('SELECT COUNT(*) n FROM coaching_messages WHERE client_id=?').get(client).n,0);assert.equal(sql.prepare('SELECT visitor_id FROM widget_submissions WHERE site_id=?').get(site).visitor_id,null);});
 await t.test('a number without a country code belongs to the country of the visitor',async()=>{
  const {site,client}=seed();
  const from=country=>({headers:{origin,'content-type':'application/json',...(country?{'x-orbit-country':country}:{})}});
  const send=(country,phone)=>widget.handleWidget(new Request(api+'/api/widget/'+site,{method:'POST',...from(country),body:JSON.stringify(enquiry({phone}))}),site);
  const config=async country=>(await (await widget.handleWidget(new Request(api+'/api/widget/'+site,from(country)),site)).json()).dialCode;
  for(const [country,typed,saved] of [
   ['US','(628) 555-0132','+16285550132'],['CA','1 604 555 0132','+16045550132'],['GB','07700 900123','+447700900123'],['GB','+44 (0)20 7946 0958','+442079460958'],
   ['DE','0151 23456789','+4915123456789'],['FR','06 12 34 56 78','+33612345678'],['ES','612 345 678','+34612345678'],['IT','347 123 4567','+393471234567'],['IE','085 123 4567','+353851234567'],
   ['IN','98765 43210','+919876543210'],[null,'9876543210','+919876543210'],['US','00447700900123','+447700900123'],['BR','+55 11 91234-5678','+5511912345678'],
  ]){
   sql.prepare('DELETE FROM rate_limits').run();
   assert.equal((await send(country,typed)).status,201,`${country} ${typed}`);
   assert.ok(sql.prepare('SELECT 1 FROM leads WHERE client_id=? AND phone=?').get(client,saved),`${country} ${typed} is ${saved}`);
  }
  for(const [country,typed] of [['US','123 456 7890'],['GB','9876543210'],['BR','11 91234 5678'],['US','call me']]){
   sql.prepare('DELETE FROM rate_limits').run();
   const response=await send(country,typed);
   assert.equal(response.status,400);
   assert.match((await response.json()).error,/start with \+ and the country code/i);
  }
  assert.deepEqual([await config('US'),await config('GB'),await config(null),await config('BR')],['1','44','91',null]);
 });
 await t.test('each business offers its own services, and older course sites keep working',async()=>{
  const {client}=seed();login();
  const save=(more={})=>tracking.POST(new Request(admin+'/api/tracking',{method:'POST',headers:{origin:admin,'content-type':'application/json'},body:JSON.stringify({action:'create',client,name:'Harbour Kitchens',origins:[origin],privacyUrl:origin+'/privacy',courses:[{id:'kitchen-renovation',label:'Kitchen renovation'},{id:'general',label:'General question'}],color:'#fa783c',retentionDays:30,...more})}));
  for(const courses of [[],[{id:'a',label:'Same'},{id:'b',label:'same'}],[{id:'Bad ID',label:'Kitchen'}],[{id:'a',label:'x'}],Array.from({length:13},(_,i)=>({id:'s'+i,label:'Service '+i}))])assert.equal((await save({courses})).status,400);
  const created=await save();assert.equal(created.status,201,await created.clone().text());
  const site=sql.prepare("SELECT id FROM widget_sites WHERE client_id=? AND name='Harbour Kitchens'").get(client).id;
  const {token}=await (await post(site,consent())).json(),view=course=>event({type:'course_view',path:'/',properties:{course}});
  assert.equal((await post(site,{action:'events',token,events:[view('kitchen-renovation')]})).status,200);
  assert.equal((await post(site,{action:'events',token,events:[view('mern')]})).status,400);
  assert.equal((await post(site,enquiry())).status,400,'a service of another business is refused');
  assert.equal((await post(site,enquiry({course:'kitchen-renovation'}))).status,201);
  assert.equal(sql.prepare('SELECT brief FROM leads WHERE client_id=?').get(client).brief,'Kitchen renovation');
  assert.equal((await (await report(site)).json()).courses[0].course,'kitchen-renovation');
 });
 await t.test('offers need the new WhatsApp wording, and an old page only records what it showed',async()=>{
  const {site,client}=seed(),version=shared.WHATSAPP_NOTICE_VERSION;
  const lead=()=>sql.prepare('SELECT consent_at,consent_evidence FROM leads WHERE client_id=?').get(client);
  const config=await (await widget.handleWidget(new Request(api+'/api/widget/'+site,{headers:{origin}}),site)).json();
  assert.equal(config.whatsappVersion,version);
  assert.match(config.whatsappNotice,/offers/);
  assert.equal((await post(site,enquiry())).status,201);
  assert.equal(lead().consent_at,null);
  assert.equal((await post(site,enquiry({whatsappConsent:true}))).status,201);
  assert.ok(lead().consent_evidence.includes(shared.WHATSAPP_UPDATES_NOTICE));
  assert.equal((await post(site,enquiry({whatsappConsent:true,whatsappVersion:version}))).status,201);
  assert.ok(lead().consent_evidence.includes(shared.WHATSAPP_NOTICE));
  const agreed=lead();
  assert.equal((await post(site,enquiry({whatsappConsent:true}))).status,201);
  assert.deepEqual({...lead()},{...agreed},'an older page does not replace a wider permission');
  sql.prepare("UPDATE leads SET consent_at=NULL,opted_out_at=? WHERE client_id=?").run(Date.now(),client);
  assert.equal((await post(site,enquiry({whatsappConsent:true,whatsappVersion:version}))).status,201);
  assert.equal(lead().consent_at,null,'ticking the box again does not undo STOP');
 });
 await t.test('withdrawal deletes history, unlinks the enquiry and rejects queued/replayed sessions',async()=>{const {site}=seed(),c=consent(),{token}=await (await post(site,c)).json();await post(site,{action:'events',token,events:[event()]});await post(site,enquiry({token}));assert.ok(sql.prepare('SELECT visitor_id FROM widget_submissions WHERE site_id=?').get(site).visitor_id);assert.equal((await post(site,{action:'revoke',visitorKey:c.visitorKey})).status,200);assert.equal(sql.prepare('SELECT COUNT(*) n FROM widget_events WHERE site_id=?').get(site).n,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM widget_sessions WHERE site_id=?').get(site).n,0);assert.equal(sql.prepare('SELECT visitor_id FROM widget_submissions WHERE site_id=?').get(site).visitor_id,null);assert.equal((await post(site,c)).status,409);assert.equal((await post(site,{action:'events',token,events:[event()]})).status,401);assert.equal((await post(site,consent())).status,200);});
 await t.test('reports and exports require membership; exports omit contacts and expired events',async()=>{const {site,client}=seed(),{token}=await (await post(site,consent())).json();await post(site,{action:'events',token,events:[event()]});await post(site,enquiry({token}));globalThis.__widgetHeaders=new Headers();assert.equal((await report(site)).status,401);login('outsider@gmail.com','outsider');assert.equal((await report(site)).status,403);sql.prepare('INSERT INTO memberships(id,client_id,email,created_at) VALUES(?,?,?,?)').run(crypto.randomUUID(),client,'member@gmail.com',Date.now());login('member@gmail.com','member');const res=await report(site,'&export=events');assert.equal(res.status,200);const data=await res.json();assert.equal(data.events.length,1);assert.ok(!JSON.stringify(data).includes('9876543210'));assert.ok(!JSON.stringify(data).includes('Demo Student'));sql.prepare('UPDATE widget_events SET expires_at=0 WHERE site_id=?').run(site);assert.equal((await (await report(site,'&export=events')).json()).events.length,0);await widget.purgeExpiredWidgetData(site);assert.equal(sql.prepare('SELECT COUNT(*) n FROM widget_events WHERE site_id=?').get(site).n,0);});
});

const rsa=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',rsa.publicKey),kid:'test-key',use:'sig'};
const clientId='test.apps.googleusercontent.com';
const b64=v=>Buffer.from(v).toString('base64url');
async function jwt(nonce,more={}){const now=Math.floor(Date.now()/1000),body={iss:'https://accounts.google.com',sub:'12345678',aud:clientId,iat:now,exp:now+3600,nonce,email:'owner@gmail.com',email_verified:true,name:'Owner',...more},unsigned=b64(JSON.stringify({alg:'RS256',kid:'test-key'}))+'.'+b64(JSON.stringify(body));return unsigned+'.'+b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',rsa.privateKey,new TextEncoder().encode(unsigned)));}
const certs=async()=>Response.json({keys:[jwk]});
function configure(){globalThis.__widgetEnv.ORBIT_GOOGLE_CLIENT_ID=clientId;globalThis.__widgetEnv.ORBIT_GOOGLE_CLIENT_SECRET='local-test-only';}

test('Google sign-in binds identity, browser, origin and authorization separately',async t=>{
 await t.test('a missing provider is unavailable and redirect targets cannot escape the site',async()=>{delete globalThis.__widgetEnv.ORBIT_GOOGLE_CLIENT_ID;assert.equal((await google.startGoogle(new Request(admin+'/api/auth/google/start'))).headers.get('location'),'/login?error=google-unavailable');for(const v of ['//evil.test','/\\evil.test','https://evil.test','/api/auth/google/start','/login'])assert.equal(paths.safeReturnPath(v),'/');assert.equal(paths.safeReturnPath('/tracking?days=7'),'/tracking?days=7');});
 await t.test('signed claims require correct issuer, audience, nonce, freshness and verified email',async()=>{configure();assert.equal((await google.verifyGoogleIdToken(await jwt('nonce'),'nonce',clientId,certs)).id,'google:12345678');for(const changes of [{iss:'evil'},{aud:'another-app'},{nonce:'wrong'},{exp:0},{email_verified:false},{email:'owner@unmanaged.test'}])await assert.rejects(google.verifyGoogleIdToken(await jwt('nonce',changes),'nonce',clientId,certs));const token=await jwt('nonce');await assert.rejects(google.verifyGoogleIdToken(token.slice(0,-8)+'invalid!','nonce',clientId,certs));});
 await t.test('a full exchange uses PKCE, single-use browser state and a host-only session',async()=>{const r=await google.startGoogle(new Request(admin+'/api/auth/google/start?return_to=%2Ftracking')),url=new URL(r.headers.get('location')),flowCookie=r.headers.getSetCookie()[0].split(';')[0];assert.equal(url.hostname,'accounts.google.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.equal(url.searchParams.get('scope'),'openid email profile');const state=url.searchParams.get('state'),nonce=url.searchParams.get('nonce');let exchanges=0;const fetcher=async(u,o)=>{if(u.includes('/certs'))return certs();exchanges++;assert.ok(o.body.get('code_verifier'));assert.equal(o.body.get('redirect_uri'),admin+'/api/auth/google/callback');return Response.json({id_token:await jwt(nonce)});};const callback=cookie=>new Request(admin+'/api/auth/google/callback?state='+state+'&code=test-code',{headers:{cookie}});
 assert.match((await google.finishGoogle(callback(''),fetcher)).headers.get('location'),/error/);assert.equal(exchanges,0);
 const done=await google.finishGoogle(callback(flowCookie),fetcher);assert.equal(done.headers.get('location'),'/tracking');const setCookie=done.headers.getSetCookie().find(s=>s.startsWith('__Host-orbitflow_session='));assert.match(setCookie,/HttpOnly; Secure; SameSite=Lax/);assert.ok(!setCookie.includes('Domain='));const session=setCookie.split(';')[0];assert.equal((await google.googleUser(new Headers({cookie:session,'x-orbit-site-host':'admin.orbitflow.work'}))).email,'owner@gmail.com');assert.equal(await google.googleUser(new Headers({cookie:session,'x-orbit-site-host':'app.orbitflow.work'})),null);assert.match((await google.finishGoogle(callback(flowCookie),fetcher)).headers.get('location'),/error/);assert.equal(exchanges,1);
 globalThis.__widgetHeaders=new Headers({cookie:session,'x-orbit-site-host':'admin.orbitflow.work'});assert.equal((await access.ownerAccess()).owner,true);
 assert.equal((await google.signOutGoogle(new Request(admin+'/api/auth/signout',{method:'POST',headers:{cookie:session,origin:'https://evil.test'}}))).status,403);assert.equal((await google.signOutGoogle(new Request(admin+'/api/auth/signout',{method:'POST',headers:{cookie:session,origin:admin}}))).status,303);assert.equal(await google.googleUser(new Headers({cookie:session,'x-orbit-site-host':'admin.orbitflow.work'})),null);
 });
 await t.test('identity headers from a browser never sign anyone in',async()=>{
  configure();
  globalThis.__widgetHeaders=new Headers({'oai-authenticated-user-email':'owner@gmail.com','oai-authenticated-user-id':'owner','x-orbit-site-host':'admin.orbitflow.work'});
  await assert.rejects(access.ownerAccess(),{status:401});
 });
 await t.test('a workers.dev address can sign people in only when it is the configured test address',async()=>{
  configure();
  const test='https://orbitflow.example.workers.dev',start=origin=>google.startGoogle(new Request(origin+'/api/auth/google/start'));
  const headers=signedIn(sql,'owner@gmail.com','google:owner','orbitflow.example.workers.dev');
  assert.match((await start(test)).headers.get('location'),/error=try-again/);
  assert.equal(await google.googleUser(headers),null);
  globalThis.__widgetEnv.ORBIT_TEST_ORIGIN=test;
  try{
   assert.equal(new URL((await start(test)).headers.get('location')).searchParams.get('redirect_uri'),test+'/api/auth/google/callback');
   assert.equal((await google.googleUser(headers)).email,'owner@gmail.com');
   assert.match((await start('https://orbitflow.attacker.workers.dev')).headers.get('location'),/error=try-again/);
   globalThis.__widgetEnv.ORBIT_TEST_ORIGIN='https://attacker.example';
   assert.match((await start('https://attacker.example')).headers.get('location'),/error=try-again/);
  }finally{delete globalThis.__widgetEnv.ORBIT_TEST_ORIGIN;}
 });
});
