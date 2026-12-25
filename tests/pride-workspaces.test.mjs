import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
}
let queries = 0;
function prepare(query) {
  let values = [];
  return {
    bind(...args) { values = args; return this; },
    _all() { queries++; return { results: sql.prepare(query).all(...values) }; },
    async first() { queries++; return sql.prepare(query).get(...values) || null; },
    async all() { return this._all(); },
    async run() { queries++; return { meta: { changes: sql.prepare(query).run(...values).changes } }; },
  };
}
const db = { prepare, async batch(statements) {
  sql.exec('BEGIN');
  try { const out = statements.map(s => s._all()); sql.exec('COMMIT'); return out; }
  catch (err) { sql.exec('ROLLBACK'); throw err; }
} };
globalThis.__prideEnv = { DB: db, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv };
globalThis.__prideHeaders = new Headers();
const entry = `export * as operations from './app/api/operations/route.ts';
export * as campaigns from './app/api/voice/campaigns/route.ts';
export * as publicSite from './app/api/pride/route.ts';
export * as tracking from './app/api/tracking/route.ts';
export * as voiceRoutes from './app/api/voice/route.ts';
export * as csv from './lib/voice-csv.ts';
export * as campaignEngine from './lib/voice-campaigns.ts';
export * as pride from './lib/pride.ts';
export * as voice from './lib/voice.ts';
export * as shared from './lib/voice-shared.ts';`;
const built = await build({ stdin: { contents: entry, resolveDir: new URL('..', import.meta.url).pathname }, bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24', plugins: [{ name: 'isolated-platform', setup(b) {
  b.onResolve({ filter: /^(cloudflare:workers|next\/headers|next\/navigation)$/ }, args => ({ path: args.path, namespace: 'test' }));
  b.onLoad({ filter: /.*/, namespace: 'test' }, args => ({ contents: args.path === 'cloudflare:workers' ? 'export const env=globalThis.__prideEnv;' : args.path === 'next/headers' ? 'export async function headers(){return globalThis.__prideHeaders;}' : 'export function redirect(){throw Error("Unexpected redirect");}', loader: 'js' }));
} }] });
const { operations, campaigns, publicSite, tracking, voiceRoutes, csv, campaignEngine, pride, voice, shared } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
const base = 'https://www.orbitflow.work';
const auth = (email = 'owner@example.test', id = 'owner', host = 'app.orbitflow.work') => { globalThis.__prideHeaders = signedIn(sql, email, id, host); };
const post = (route, payload, headers = {}) => route.POST(new Request(base + '/api/test', { method: 'POST', headers: { origin: base, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(payload) }));
const get = (route, search = '') => route.GET(new Request(base + '/api/test' + search));
const count = table => sql.prepare('SELECT COUNT(*) n FROM ' + table).get().n;
function reset() {
  for (const table of ['voice_attempts', 'voice_calls', 'voice_campaign_contacts', 'voice_campaigns', 'voice_settings', 'voice_suppression', 'anonymous_metrics', 'widget_submissions', 'widget_events', 'widget_sessions', 'widget_visitors', 'widget_sites', 'coaching_messages', 'coaching_bookings', 'coaching_students', 'coaching_slots', 'coaching_settings', 'operation_alerts', 'workflow_jobs', 'leads', 'case_consent_events', 'case_studies', 'memberships', 'onboarding', 'monthly_reports', 'feature_requests', 'workflows', 'clients', 'rate_limits']) sql.exec('DELETE FROM ' + table);
  globalThis.__prideEnv.ORBIT_VOICE_CONNECTORS_JSON = '{}';
  delete globalThis.__prideEnv.ORBIT_PRIDE_VOICE_CONNECTOR_JSON;
  auth();
}
async function onboard() { await pride.ensurePrideWorkspace(); return pride.PRIDE_CLIENT; }
async function member(client, email, role) {
  auth(); assert.equal((await post(operations, { action: 'addMember', client, email, role })).status, 200);
  return sql.prepare('SELECT id FROM memberships WHERE client_id=? AND email=?').get(client, email).id;
}
function connected(client) {
  sql.prepare('UPDATE voice_settings SET admin_enabled=1,client_enabled=1,test_mode=0,start_hour=0,end_hour=24 WHERE client_id=?').run(client);
  globalThis.__prideEnv.ORBIT_VOICE_CONNECTORS_JSON = JSON.stringify({ [client]: { apiKey: 'synthetic-key-not-real', orgId: 'test-org', workspaceId: 'test-workspace', appId: 'test-agent', appVersion: 3, connectionId: 'test-telephone', agentPhoneNumber: '+918000000001', templateReady: true } });
}
const csvFile = (rows, now = Date.now()) => csv.VOICE_CSV_HEADER + '\n' + rows.map(r => [r.name || 'Synthetic Contact', r.phone, '', r.type || 'customer', r.company || '', 'Indore', r.notes || '', r.permission === false ? '' : new Date(now - 1000).toISOString(), r.permission === false ? '' : 'Explicit AI-call permission with stored notes, synthetic fixture.'].map(value => /[\",\n\r]/.test(String(value)) ? '\"' + String(value).replaceAll('\"', '\"\"') + '\"' : value).join(',')).join('\n');
const enquiry = (patch = {}) => ({ action: 'enquiry', requestId: crypto.randomUUID(), name: 'Synthetic Solar Enquiry', phone: '+447700900001', email: '', kind: 'Residential solar', city: 'Indore', message: 'Please discuss solar for my residential roof.', callPermission: false, contactPermission: true, website: '', startedAt: Date.now() - 5000, ...patch });

test('Pride onboarding, workspace roles, anonymous counters and CSV calling', async t => {
  await t.test('onboarding is idempotent, creates no guessed membership and leaves calls paused', async () => {
    reset(); const c = await onboard(); await onboard();
    assert.equal(count('clients'), 1); assert.equal(count('widget_sites'), 1); assert.equal(count('voice_settings'), 1); assert.equal(count('memberships'), 0);
    assert.equal(sql.prepare('SELECT client_enabled,test_mode,business_name FROM voice_settings WHERE client_id=?').get(c).client_enabled, 0);
    assert.equal((await get(operations)).status, 200);
    auth('stranger@example.test', 'stranger'); assert.equal((await get(operations, '?client=' + c)).status, 403);
    auth(); assert.equal((await get(operations, '?client=' + c)).status, 200);
  });
  await t.test('admin can manage its own team; operator and viewer cannot elevate roles', async () => {
    reset(); const c = await onboard(); await member(c, 'admin@example.test', 'admin'); await member(c, 'operator@example.test', 'operator'); await member(c, 'viewer@example.test', 'viewer');
    auth('admin@example.test', 'admin'); assert.equal((await post(operations, { action: 'addMember', client: c, email: 'second@example.test', role: 'admin' })).status, 200);
    auth('operator@example.test', 'operator'); assert.equal((await post(operations, { action: 'addMember', client: c, email: 'operator@example.test', role: 'admin' })).status, 403);
    assert.equal((await post(voiceRoutes, { action: 'activate', client: c, enabled: true, revision: 0 })).status, 403);
    auth('viewer@example.test', 'viewer'); assert.equal((await get(operations, '?client=' + c)).status, 200);
    assert.equal((await post(campaigns, { action: 'preview', client: c, csv: 'name,phone\nSomeone,9876543210' })).status, 403);
    const data = await (await get(operations, '?client=' + c)).json(); assert.deepEqual(data.members, []);
  });
  await t.test('client users cannot use owner admin host or read another tenant', async () => {
    reset(); const c = await onboard(); await member(c, 'admin@example.test', 'admin');
    const other = crypto.randomUUID(); sql.prepare("INSERT INTO clients(id,name,intake_key_hash,created_at) VALUES(?,'Other','test',?)").run(other, Date.now());
    auth('admin@example.test', 'admin', 'admin.orbitflow.work'); assert.equal((await get(operations, '?client=' + c)).status, 403);
    auth('admin@example.test', 'admin'); assert.equal((await get(operations, '?client=' + other)).status, 403);
    assert.equal((await get(campaigns, '?client=' + other)).status, 403);
    auth(); assert.equal((await get(operations, '?client=' + other)).status, 200);
  });
  await t.test('last admin cannot be revoked or demoted, and stable identity survives reactivation', async () => {
    reset(); const c = await onboard(), id = await member(c, 'admin@example.test', 'admin');
    auth('admin@example.test', 'google:admin'); await get(operations, '?client=' + c);
    assert.equal((await post(operations, { action: 'revokeMember', client: c, id })).status, 409);
    assert.equal((await post(operations, { action: 'addMember', client: c, email: 'admin@example.test', role: 'viewer' })).status, 409);
    auth(); assert.equal((await post(operations, { action: 'revokeMember', client: c, id })).status, 200);
    await member(c, 'admin@example.test', 'admin');
    auth('admin@example.test', 'google:different'); assert.equal((await get(operations, '?client=' + c)).status, 403);
    auth('changed@example.test', 'google:admin'); assert.equal((await get(operations, '?client=' + c)).status, 200);
  });
  await t.test('a member from the removed ChatGPT sign-in gets in with Google only after being added again', async () => {
    reset(); const c = await onboard(), id = await member(c, 'member@example.test', 'operator');
    sql.prepare("UPDATE memberships SET user_id='old-chatgpt-id' WHERE id=?").run(id);
    auth('member@example.test', 'google:member'); assert.equal((await get(operations, '?client=' + c)).status, 403);
    await member(c, 'member@example.test', 'operator');
    auth('someone@example.test', 'old-chatgpt-id'); assert.equal((await get(operations, '?client=' + c)).status, 403);
    auth('member@example.test', 'google:member'); assert.equal((await get(operations, '?client=' + c)).status, 200);
    assert.equal(sql.prepare('SELECT user_id FROM memberships WHERE id=?').get(id).user_id, 'google:member');
  });
  await t.test('CSV parses quotes and normalizes duplicate phones; malformed imports write nothing', async () => {
    reset(); const c = await onboard();
    const parsed = csv.parseVoiceCsv('name,phone,notes\n"Test, Contact",9876543210,"two\nlines"\nAnother,+919876543210,duplicate');
    assert.equal(parsed.contacts.length, 1); assert.equal(parsed.contacts[0].notes, 'two\nlines'); assert.equal(parsed.duplicates, 1); assert.equal(parsed.eligible, 0);
    const bad = await post(campaigns, { action: 'import', client: c, id: crypto.randomUUID(), name: 'Bad import', csv: 'name,phone\n"Unclosed,123' });
    assert.equal(bad.status, 400); assert.equal(count('leads'), 0); assert.equal(count('voice_campaigns'), 0);
    assert.equal(csv.parseVoiceCsv('name,phone,call_consent_at,call_consent_evidence\nTest,9876543210,2020-01-01T00:00:00Z,Explicit old permission').errors.length, 1);
  });
  await t.test('500 contacts import using bounded queries, saved drafts do not call and replay is idempotent', async () => {
    reset(); const c = await onboard(), id = crypto.randomUUID(), now = Date.now();
    const file = csvFile(Array.from({ length: 500 }, (_, i) => ({ phone: '+4477009' + String(i).padStart(5, '0'), permission: false })), now);
    queries = 0; await campaignEngine.importCampaign(c, id, 'Large draft', file, 'owner', now);
    assert.ok(queries < 20, 'Import must not issue one database call per row'); assert.equal(count('leads'), 500); assert.equal(count('voice_campaign_contacts'), 500); assert.equal(count('voice_calls'), 0);
    assert.equal((await campaignEngine.importCampaign(c, id, 'Large draft', file, 'owner', now)).duplicate, true);
    assert.equal(count('voice_campaign_contacts'), 500);
    await assert.rejects(campaignEngine.importCampaign(c, id, 'Different title', file, 'owner', now), err => err.status === 409);
  });
  await t.test('campaign start requires configured calling and skips missing permission and suppressed numbers', async () => {
    reset(); const c = await onboard(), id = crypto.randomUUID(), now = Date.now();
    await campaignEngine.importCampaign(c, id, 'Permission checks', csvFile([{ phone: '+447700900001' }, { phone: '+447700900002', permission: false }, { phone: '+447700900003' }], now), 'owner', now);
    await assert.rejects(campaignEngine.setCampaignStatus(c, id, true, now), err => err.status === 409);
    connected(c); await voice.suppressVoiceContact(c, '+447700900003', 'synthetic opt-out', now);
    await campaignEngine.setCampaignStatus(c, id, true, now);
    assert.equal(count('voice_calls'), 1); assert.equal(sql.prepare("SELECT COUNT(*) n FROM voice_campaign_contacts WHERE status='skipped'").get().n, 2);
    assert.deepEqual(sql.prepare("SELECT reason FROM voice_campaign_contacts WHERE status='skipped' ORDER BY reason").all().map(r=>r.reason), ['do_not_call','permission_missing']);
    assert.equal(sql.prepare('SELECT expires_at FROM voice_calls').get().expires_at, now - 1000 + 30 * 86400000);
  });
  await t.test('paused campaigns do not dial; runner starts only one call and stores the returned conversation', async () => {
    reset(); const c = await onboard(), id = crypto.randomUUID(), now = Date.now(); connected(c);
    await campaignEngine.importCampaign(c, id, 'Customer and vendor', csvFile([{ phone: '+447700900001', type: 'vendor', company: 'Synthetic supply' }, { phone: '+447700900002' }], now), 'owner', now);
    await campaignEngine.setCampaignStatus(c, id, true, now); await campaignEngine.setCampaignStatus(c, id, false, now);
    const requests = [], transport = async (url, options) => { const payload = JSON.parse(options.body); requests.push(payload); return Response.json({ attempt_id: 'synthetic-provider-' + requests.length }); };
    await voice.processVoiceCalls(c, transport, now); assert.equal(requests.length, 0);
    await campaignEngine.setCampaignStatus(c, id, true, now);
    await Promise.all([voice.processVoiceCalls(c, transport, now), voice.processVoiceCalls(c, transport, now)]);
    assert.equal(requests.length, 1); assert.equal(requests[0].app_config.agent_variables.business_name, 'Pride Ecotech');
    assert.ok(!requests[0].app_config.app_overrides.initial_bot_message.includes('OrbitFlow'));
    assert.match(requests[0].app_config.agent_variables.role_context, /Do not claim they submitted an enquiry form/);
    const english = shared.openingLine('Pride Ecotech', 'English', true); assert.ok(!english.includes('enquiry'));
    const attempt = sql.prepare('SELECT * FROM voice_attempts').get(); const webhookUrl = new URL(requests[0].webhook_config.url);
    await voice.acceptVoiceResult(attempt.id, webhookUrl.searchParams.get('token'), { attempt_id: attempt.provider_id, status: 'connected', channel_info: { channel_type: 'v2v', channel_provider: 'synthetic', agent_phone_number: '+918000000001' }, duration: 20, final_agent_variables: { outcome: 'interested', summary: 'Synthetic contact requests a human callback.', interest: 'Solar equipment', callback_request: 'Tomorrow', next_action: 'Human callback', do_not_call: false }, interaction_transcript: [{ role: 'agent', en_text: 'I am the Pride Ecotech AI assistant.' }, { role: 'user', en_text: 'Please arrange a human callback.' }] }, now);
    assert.equal(sql.prepare('SELECT status FROM voice_calls WHERE id=?').get(attempt.call_id).status, 'completed');
    assert.equal(JSON.parse(sql.prepare('SELECT transcript FROM voice_attempts').get().transcript).length, 2);
    await voice.processVoiceCalls(c, transport, now + 1000); assert.equal(requests.length, 2);
    const report = await (await get(campaigns, '?client=' + c + '&campaign=' + id)).json(); assert.equal(report.contacts.length, 2); assert.equal(report.campaigns[0].completed, 1);
  });
  await t.test('another campaign cannot overwrite existing consent or queue the same phone twice', async () => {
    reset(); const c = await onboard(), first = crypto.randomUUID(), second = crypto.randomUUID(), now = Date.now(); connected(c);
    await campaignEngine.importCampaign(c, first, 'First', csvFile([{ phone: '+447700900001', permission: false }], now), 'owner', now);
    await campaignEngine.importCampaign(c, second, 'Second', csvFile([{ phone: '+447700900001' }], now), 'owner', now);
    await campaignEngine.setCampaignStatus(c, second, true, now); assert.equal(count('voice_calls'), 0); assert.equal(sql.prepare('SELECT call_consent_at FROM leads').get().call_consent_at, null);
    const other = crypto.randomUUID(); sql.prepare("INSERT INTO clients(id,name,intake_key_hash,created_at) VALUES(?,'Other','test',?)").run(other, now);
    await assert.rejects(campaignEngine.importCampaign(other, first, 'First', csvFile([{ phone: '+447700900002' }], now), 'owner', now), err => err.status === 409);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM leads WHERE client_id=?').get(other).n, 0);
  });
  await t.test('public solar form saves contact details without requiring AI-call permission', async () => {
    reset(); const c = await onboard(), data = enquiry(); connected(c);
    assert.equal((await post(publicSite, data)).status, 201); assert.equal(count('leads'), 1); assert.equal(count('widget_submissions'), 1); assert.equal(count('voice_calls'), 0);
    assert.equal(sql.prepare('SELECT client_id,call_consent_at FROM leads').get().client_id, c);
    assert.equal((await post(publicSite, data)).status, 201); assert.equal(count('leads'), 1);
    assert.equal((await post(publicSite, { ...data, name: 'Different contact' })).status, 409);
    assert.equal((await post(publicSite, enquiry({ contactPermission: false }))).status, 400);
  });
  await t.test('AI-call form replay preserves permission time and queues exactly once', async () => {
    reset(); const c = await onboard(); connected(c); const data = enquiry({ callPermission: true });
    const first = await post(publicSite, data); assert.equal(first.status, 201); assert.equal(first.headers.get('X-Orbit-Drain-Calls'), c);
    const original = sql.prepare('SELECT call_consent_at FROM leads').get().call_consent_at;
    assert.equal((await post(publicSite, data)).status, 201); assert.equal(count('voice_calls'), 1); assert.equal(sql.prepare('SELECT call_consent_at FROM leads').get().call_consent_at, original);
    // Simulate an interruption after the lead committed but before its form receipt.
    sql.exec('DELETE FROM widget_submissions'); assert.equal((await post(publicSite, data)).status, 201); assert.equal(count('leads'), 1); assert.equal(count('widget_submissions'), 1);
  });
  await t.test('workspace feature switches apply to Pride tracking and calling campaigns', async () => {
    reset(); const c = await onboard();
    await member(c, 'operator@example.test', 'operator');
    sql.prepare('UPDATE clients SET tracking_enabled=0 WHERE id=?').run(c);
    sql.prepare('UPDATE voice_settings SET admin_enabled=0 WHERE client_id=?').run(c);
    const response = await post(publicSite, { action: 'metric', event: 'page_view' });
    assert.equal(response.status, 200);
    assert.equal(count('anonymous_metrics'), 0);
    auth('operator@example.test', 'operator');
    assert.equal((await get(tracking, '?site=' + pride.PRIDE_SITE)).status, 403);
    assert.equal((await get(campaigns, '?client=' + c)).status, 403);
    assert.equal((await post(campaigns, { action: 'preview', client: c, csv: csvFile([{ phone: '+447700900001' }]) })).status, 403);
    assert.equal(count('voice_campaigns'), 0);
  });
  await t.test('anonymous metrics reject arbitrary data and never create a visitor or link to an enquiry', async () => {
    reset(); const c = await onboard();
    assert.equal((await post(publicSite, { action: 'metric', event: 'page_view' })).status, 200);
    assert.equal((await post(publicSite, { action: 'metric', event: 'page_view' })).status, 200);
    assert.equal((await post(publicSite, { action: 'metric', event: 'page_view', email: 'hidden@example.test' })).status, 400);
    assert.equal((await post(publicSite, { action: 'metric', event: 'page_view' }, { dnt: '1' })).status, 200);
    assert.equal(sql.prepare('SELECT count FROM anonymous_metrics').get().count, 2);
    assert.equal(count('widget_visitors'), 0); assert.equal(count('widget_events'), 0); assert.equal(count('widget_sessions'), 0);
    await post(publicSite, enquiry()); assert.equal(count('widget_visitors'), 0);
    await member(c, 'viewer@example.test', 'viewer'); auth('viewer@example.test', 'viewer');
    const report = await (await get(tracking, '?site=' + pride.PRIDE_SITE)).json(); assert.equal(report.anonymous.counters[0].count, 2); assert.equal(report.submissions.length, 1);
    auth('outsider@example.test', 'outsider'); assert.equal((await get(tracking, '?site=' + pride.PRIDE_SITE)).status, 403);
  });
});
