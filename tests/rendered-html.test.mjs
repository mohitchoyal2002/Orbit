import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
registerHooks({resolve(specifier,context,next){if(specifier==='cloudflare:workers')return {url:'data:text/javascript,export const env = {};',shortCircuit:true};return next(specifier,context)}});
const {default:worker}=await import('../dist/server/index.js');
const env={ASSETS:{fetch:async()=>new Response('Not found',{status:404})}};
const ctx={waitUntil(){},passThroughOnException(){}};
test('finished website renders meaningful HTML and security headers',async()=>{
 for(const [path,title] of [['/','No lead left'],['/privacy','Your data.'],['/terms','What we both'],['/refunds','Payments are not refunded']]){
  const response=await worker.fetch(new Request('http://localhost'+path,{headers:{accept:'text/html'}}),env,ctx);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  const html=await response.text();assert.ok(html.includes(title));assert.ok(!html.includes('Starter Project'));assert.ok(!html.includes('name="codex-preview"'));assert.ok(!html.includes('owner@example.test'));
 }
});

test('the scroll story is labelled, readable without JavaScript, and comes before services',async()=>{
 const response=await worker.fetch(new Request('http://localhost/',{headers:{accept:'text/html'}}),env,ctx);
 const html=await response.text();
 const start=html.indexOf('id="proof"');
 const end=html.indexOf('id="solutions"');
 assert.ok(start>-1&&end>start);
 const story=html.slice(start,end);
 for(const text of ['Simulated example','no messages sent','Catch the request.','Reply with context.','Plan the next step.','Get a demo'])assert.ok(story.includes(text),text);
 for(const tag of story.match(/<video\b[^>]*>/g)||[])assert.ok(!/\ssrc=/.test(tag),'video must not fetch before visibility and motion checks');
});

test('the public page speaks to every country and is open about what is limited',async()=>{
 const visit=new Request('http://localhost/',{headers:{accept:'text/html'}});
 Object.defineProperty(visit,'cf',{value:{country:'US'}});
 const html=await (await worker.fetch(visit,env,ctx)).text();
 for(const word of [/coaching/i,/counsellor/i,/institute/i,/enquir(y|ies)\b(?=[^"<>]*<)/i,/GDPR/])assert.doesNotMatch(html.replace(/<script[\s\S]*?<\/script>/g,''),word);
 assert.match(html,/WhatsApp does not currently deliver offers to phone numbers in the United States/);
 assert.match(html,/COMING SOON/);
 for(const id of ['solutions','in-action','process','pricing','faq'])assert.ok(html.includes(`href="#${id}"`)&&html.includes(`id="${id}"`),id);
 for(const path of ['/privacy','/terms','/refunds'])assert.ok(html.includes(`href="${path}"`),path);
 assert.match(html,/property="og:image" content="https:\/\/www\.orbitflow\.work\/images\/orbitflow-share\.jpg"/);
});
