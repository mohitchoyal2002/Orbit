import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(f => f.endsWith('.sql')).sort()) sqlite.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
function prepare(sql) {
  let values = [];
  return {
    bind(...args) { values = args; return this; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
    read() { return { results: sqlite.prepare(sql).all(...values), success: true }; },
    async all() { return this.read(); },
    async run() { return { success: true, meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
  };
}
const db = {
  prepare,
  // A campaign sends several messages at once, so a batch must finish without giving way to another one.
  async batch(statements) {
    sqlite.exec('BEGIN');
    try { const results = statements.map(statement => statement.read()); sqlite.exec('COMMIT'); return results; }
    catch (err) { sqlite.exec('ROLLBACK'); throw err; }
  },
};
const secret = 'app-secret-for-tests-only', verifyToken = 'webhook-token-for-tests-only';
const settings = { ORBIT_META_APP_ID: '1234567890', ORBIT_META_APP_SECRET: secret, ORBIT_META_CONFIG_ID: '9876543210', ORBIT_META_WEBHOOK_TOKEN: verifyToken, ORBIT_META_TOKEN_KEY: 'encryption-key-for-tests-only-0001' };
globalThis.__waEnv = { DB: db, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv, ...settings };
globalThis.__waHeaders = new Headers();
const built = await build({
  stdin: { contents: 'export * as api from "./app/api/whatsapp/route.ts"; export * as hook from "./app/api/whatsapp/webhook/route.ts"; export * as media from "./app/api/whatsapp/media/route.ts"; export * as engine from "./lib/whatsapp-messages.ts"; export * as shared from "./lib/whatsapp-shared.ts"; export * as widget from "./lib/widget-shared.ts";', resolveDir: new URL('..', import.meta.url).pathname },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node24',
  plugins: [{ name: 'whatsapp-test-platform', setup(b) {
    b.onResolve({ filter: /^(cloudflare:workers|next\/headers|next\/navigation)$/ }, args => ({ path: args.path, namespace: 'test-platform' }));
    b.onLoad({ filter: /.*/, namespace: 'test-platform' }, args => ({ contents: args.path === 'cloudflare:workers' ? 'export const env=globalThis.__waEnv;' : args.path === 'next/headers' ? 'export async function headers(){return globalThis.__waHeaders;}' : 'export function redirect(){throw new Error("Unexpected API redirect");}', loader: 'js' }));
  } }],
});
const { api, hook, media, engine, shared, widget } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

// Stands in for Meta. No test reaches the network.
const meta = { calls: [], send: null, remote: [], phones: ['555001'], phone: {}, register: null, create: null };
const failure = (code, status = 400, extra = {}) => Response.json({ error: { code, message: 'x', ...extra } }, { status });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), method = init.method ?? 'GET', body = init.body ? JSON.parse(init.body) : null;
  const path = url.pathname.replace(/^\/v[\d.]+\//, '');
  meta.calls.push({ method, path, body, url, token: init.headers?.Authorization });
  assert.notEqual(init.redirect, 'error', 'Cloudflare Workers reject this redirect mode');
  if (url.hostname === 'lookaside.fbsbx.com') return new Response('file-bytes', { headers: { 'content-type': 'text/html' } });
  assert.equal(url.hostname, 'graph.facebook.com');
  if (path === 'oauth/access_token') return url.searchParams.get('code') === 'bad-code-0000' ? failure(100) : Response.json({ access_token: 'client-access-token' });
  if (path.endsWith('/phone_numbers')) return Response.json({ data: meta.phones.map(id => ({ id })) });
  if (path.endsWith('/subscribed_apps')) return Response.json({ success: true });
  if (path.endsWith('/register')) return meta.register?.(body) ?? Response.json({ success: true });
  if (path.endsWith('/message_templates')) {
    if (method === 'POST') return meta.create?.(body) ?? Response.json({ id: '7001', status: 'PENDING', category: body.category });
    return Response.json(method === 'DELETE' ? { success: true } : { data: meta.remote });
  }
  if (path.endsWith('/messages')) return meta.send?.(body) ?? Response.json({ messages: [{ id: 'wamid.' + meta.calls.length }] });
  if (path === 'media-1') return Response.json({ url: 'https://lookaside.fbsbx.com/file', mime_type: meta.mime ?? 'image/jpeg' });
  return Response.json({ id: path, display_phone_number: '+91 98765 00000', verified_name: 'Purple', quality_rating: 'GREEN', status: 'CONNECTED', platform_type: 'CLOUD_API', whatsapp_business_manager_messaging_limit: 'TIER_250', ...meta.phone });
};
const sends = () => meta.calls.filter(call => call.path.endsWith('/messages'));

const origin = 'https://orbit.example';
const auth = (email = 'client@example.test', id = 'member') => { globalThis.__waHeaders = signedIn(sqlite, email, id); };
const get = query => api.GET(new Request(`${origin}/api/whatsapp${query}`));
const post = (payload, headers = {}) => api.POST(new Request(`${origin}/api/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', origin, ...headers }, body: JSON.stringify(payload) }));
const ok = async (response, status = 200) => { const result = await response.json(); assert.equal(response.status, status, JSON.stringify(result)); return result; };
const row = (sql, ...values) => sqlite.prepare(sql).get(...values);

function reset() {
  for (const table of ['whatsapp_messages', 'whatsapp_campaigns', 'whatsapp_contacts', 'whatsapp_templates', 'whatsapp_accounts', 'leads', 'memberships', 'clients', 'rate_limits']) sqlite.exec(`DELETE FROM ${table}`);
  Object.assign(globalThis.__waEnv, settings);
  Object.assign(meta, { calls: [], send: null, remote: [], phones: ['555001'], phone: {}, register: null, create: null, mime: undefined });
}
function workspace(email = 'client@example.test', user = 'member', enabled = 1) {
  const id = crypto.randomUUID(), now = Date.now();
  sqlite.prepare('INSERT INTO clients(id,name,intake_key_hash,active,whatsapp_enabled,created_at) VALUES(?,?,?,1,?,?)').run(id, 'Purple', 'x', enabled, now);
  sqlite.prepare('INSERT INTO memberships(id,client_id,email,user_id,active,role,created_at) VALUES(?,?,?,?,1,?,?)').run(crypto.randomUUID(), id, email, user, "admin", now);
  return id;
}
function lead(client, phone, more = {}) {
  const id = crypto.randomUUID(), now = Date.now();
  const data = { id, client_id: client, external_ref: id, payload_hash: id, name: 'Asha Verma', email: 'asha@example.test', phone, brief: 'Test', consent_at: now - 1000, consent_evidence: 'Form reference 1', created_at: now, updated_at: now, ...more };
  sqlite.prepare(`INSERT INTO leads(${Object.keys(data)}) VALUES(${Object.keys(data).map(() => '?')})`).run(...Object.values(data));
  return id;
}
async function connected(phoneId = '555001', wabaId = '444001', email, user) {
  const client = workspace(email, user);
  auth(email, user);
  meta.phones = [phoneId];
  await ok(await post({ action: 'connect', client, code: 'good-code-0000', wabaId, phoneId }));
  meta.calls = [];
  return client;
}
function template(client, more = {}) {
  const id = crypto.randomUUID(), now = Date.now();
  const data = { id, client_id: client, meta_id: id, name: 'offer_' + id.slice(0, 6), title: 'Offer', language: 'en', category: 'MARKETING', status: 'APPROVED', body: 'Hi {{name}}, get {{offer}} until Sunday with us.', footer: 'Reply STOP to opt out', created_at: now, updated_at: now, ...more };
  sqlite.prepare(`INSERT INTO whatsapp_templates(${Object.keys(data)}) VALUES(${Object.keys(data).map(() => '?')})`).run(...Object.values(data));
  return id;
}
function event(changes, { waba = '444001', sign = secret } = {}) {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: waba, changes }] });
  return hook.POST(new Request('https://app.orbitflow.work/api/whatsapp/webhook', { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', sign).update(body).digest('hex') }, body }));
}
const seconds = (at = Date.now()) => String(Math.floor(at / 1000));
const value = (more, phoneId = '555001') => ({ messaging_product: 'whatsapp', metadata: { phone_number_id: phoneId }, ...more });
const incoming = (body, { from = '919876543210', id = 'wamid.in.' + crypto.randomUUID(), at, phoneId, ...more } = {}) =>
  event([{ field: 'messages', value: value({ contacts: [{ wa_id: from, profile: { name: 'Asha V' } }], messages: [{ id, from, timestamp: seconds(at), type: 'text', text: { body }, ...more }] }, phoneId) }]);
const report = (id, status, more = {}) => event([{ field: 'messages', value: value({ statuses: [{ id, status, timestamp: seconds(), recipient_id: '919876543210', ...more }] }) }]);
const campaign = (client, templateId, more = {}) => post({ action: 'campaign', client, requestId: crypto.randomUUID(), template: templateId, audience: 'all', values: { offer: '20% off' }, ...more });

test('WhatsApp workspace: connection, chats, templates and campaigns', async t => {
  await t.test('only signed-in members of a workspace with WhatsApp on can use it', async () => {
    reset();
    const client = workspace(), other = workspace('other@example.test', 'other'), off = workspace('client@example.test', 'member', 0);
    globalThis.__waHeaders = new Headers();
    assert.equal((await get(`?client=${client}`)).status, 401);
    assert.equal((await post({ action: 'refresh', client })).status, 401);
    auth();
    const state = await ok(await get(`?client=${client}`));
    assert.equal(state.connection, null);
    assert.equal(state.setup.ready, true);
    for (const id of [other, off]) {
      assert.equal((await get(`?client=${id}`)).status, 403);
      assert.equal((await get(`?client=${id}&view=chats`)).status, 403);
      assert.equal((await post({ action: 'refresh', client: id })).status, 403);
    }
    assert.equal((await post({ action: 'refresh', client }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await post({ action: 'unknown', client })).status, 400);
    assert.equal((await get('')).status, 403);
    auth('owner@example.test', 'owner');
    assert.equal((await get(`?client=${off}`)).status, 200);
    assert.equal((await post({ action: 'refresh', client: off })).status, 403);
  });

  await t.test('viewers cannot send messages and operators cannot connect accounts', async () => {
    reset(); auth(); const client = workspace();
    sqlite.prepare("UPDATE memberships SET role='viewer' WHERE client_id=?").run(client);
    assert.equal((await get('?client='+client)).status, 200);
    assert.equal((await post({action:'continue',client})).status, 403);
    sqlite.prepare("UPDATE memberships SET role='operator' WHERE client_id=?").run(client);
    assert.equal((await post({action:'connect',client,code:'good-code-0000',wabaId:'444001',phoneId:'555001'})).status, 403);
    assert.equal(meta.calls.length, 0);
  });
  await t.test('connecting stores an encrypted token and never returns it', async () => {
    reset();
    const client = workspace();
    auth();
    assert.equal((await post({ action: 'connect', client, code: 'bad-code-0000', wabaId: '444001', phoneId: '555001' })).status, 400);
    assert.equal((await post({ action: 'connect', client, code: 'good-code-0000', wabaId: '444001', phoneId: '555999' })).status, 400, 'a number outside the account is refused');
    assert.equal(row('SELECT COUNT(*) n FROM whatsapp_accounts').n, 0);
    meta.remote = [{ id: '6001', name: 'welcome_note', language: 'en', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hello {{1}}, thanks for writing to us.' }] }];
    await ok(await post({ action: 'connect', client, code: 'good-code-0000', wabaId: '444001', phoneId: '555001' }));
    const saved = row('SELECT * FROM whatsapp_accounts');
    assert.equal(saved.status, 'connected');
    assert.ok(!JSON.stringify(saved).includes('client-access-token'));
    assert.ok(meta.calls.some(call => call.method === 'POST' && call.path === '444001/subscribed_apps' && call.token === 'Bearer client-access-token'));
    const text = await (await get(`?client=${client}`)).text(), state = JSON.parse(text);
    assert.ok(!text.includes('client-access-token') && !text.includes(saved.token) && !text.includes(secret));
    assert.equal(state.connection.display_phone, '+91 98765 00000');
    assert.equal(state.templates[0].title, 'Welcome note');

    const second = workspace('second@example.test', 'second');
    auth('second@example.test', 'second');
    assert.equal((await post({ action: 'connect', client: second, code: 'good-code-0000', wabaId: '444001', phoneId: '555001' })).status, 409, 'one number belongs to one workspace');
    auth();
    await ok(await post({ action: 'disconnect', client }));
    assert.deepEqual({ ...row('SELECT status,token,phone_id,pin FROM whatsapp_accounts') }, { status: 'disconnected', token: null, phone_id: null, pin: null });
    assert.ok(meta.calls.some(call => call.method === 'DELETE' && call.path === '444001/subscribed_apps'));
  });

  await t.test('a number with its own two-step PIN waits for that PIN', async () => {
    reset();
    const client = workspace();
    auth();
    meta.phone = { status: 'PENDING', platform_type: 'NOT_APPLICABLE' };
    meta.register = body => body.pin === '112233' ? null : failure(133005);
    await ok(await post({ action: 'connect', client, code: 'good-code-0000', wabaId: '444001', phoneId: '555001' }));
    assert.deepEqual({ ...row('SELECT status,error_code FROM whatsapp_accounts') }, { status: 'needs_pin', error_code: 'pin' });
    assert.equal((await post({ action: 'register', client, pin: '12' })).status, 400);
    assert.equal((await post({ action: 'register', client, pin: '999999' })).status, 400);
    await ok(await post({ action: 'register', client, pin: '112233' }));
    assert.equal(row('SELECT status FROM whatsapp_accounts').status, 'connected');
  });

  await t.test('missing server settings keep connecting closed', async () => {
    reset();
    const client = workspace();
    globalThis.__waEnv.ORBIT_META_APP_SECRET = '';
    auth();
    assert.deepEqual((await ok(await get(`?client=${client}`))).setup, { ready: false, missing: [], appId: '1234567890', configId: '9876543210', version: 'v27.0' });
    assert.equal((await post({ action: 'connect', client, code: 'good-code-0000', wabaId: '444001' })).status, 409);
    assert.equal(meta.calls.length, 0);
    assert.equal((await event([])).status, 403);
    auth('owner@example.test', 'owner');
    assert.deepEqual((await ok(await get(''))).setup, { ready: false, missing: ['ORBIT_META_APP_SECRET'] });
  });

  await t.test('the webhook needs the verify token and a valid signature', async () => {
    reset();
    const verify = token => hook.GET(new Request(`https://app.orbitflow.work/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`));
    const accepted = await verify(verifyToken);
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), '42');
    assert.equal((await verify('wrong')).status, 403);
    const client = await connected();
    assert.equal((await event([{ field: 'messages', value: value({ messages: [] }) }], { sign: 'wrong-secret' })).status, 403);
    assert.equal((await event([{ field: 'something_new', value: { odd: true } }, { field: 'messages', value: 'odd' }])).status, 200);
    assert.equal((await incoming('Hello', { phoneId: '555777' })).status, 200);
    assert.equal(row('SELECT COUNT(*) n FROM whatsapp_messages').n, 0, 'an unknown number is ignored');
    assert.equal((await incoming('Hello')).status, 200);
    assert.equal(row('SELECT client_id FROM whatsapp_messages').client_id, client);
  });

  await t.test('messages arrive once, show as unread and stay in their own workspace', async () => {
    reset();
    const second = await connected('555002', '444002', 'other@example.test', 'other');
    const client = await connected();
    lead(client, '+919876543210', { name: 'Asha Verma' });
    await incoming('What are the fees?', { id: 'wamid.same' });
    await incoming('What are the fees?', { id: 'wamid.same' });
    const { chats } = await ok(await get(`?client=${client}&view=chats`));
    assert.equal(chats.length, 1);
    assert.equal(chats[0].name, 'Asha Verma');
    assert.equal(chats[0].unread, 1);
    assert.equal((await ok(await get(`?client=${client}`))).unread, 1);
    const { thread } = await ok(await get(`?client=${client}&view=chats&contact=${chats[0].id}`));
    assert.deepEqual(thread.messages.map(item => [item.direction, item.body]), [['inbound', 'What are the fees?']]);
    await ok(await post({ action: 'read', client, contact: chats[0].id }));
    assert.equal((await ok(await get(`?client=${client}&view=chats`))).chats[0].unread, 0);
    for (const [q, found] of [['asha', 1], ['98765', 1], ['nobody', 0], ['%', 0], ['आशा वर्मा'.repeat(6), 0]]) assert.equal((await ok(await get(`?client=${client}&view=chats&q=${encodeURIComponent(q)}`))).chats.length, found, q);
    auth('other@example.test', 'other');
    assert.equal((await ok(await get(`?client=${second}&view=chats`))).chats.length, 0);
    assert.equal((await get(`?client=${second}&view=chats&contact=${chats[0].id}`)).status, 404);
    assert.equal((await post({ action: 'reply', client: second, contact: chats[0].id, requestId: crypto.randomUUID(), text: 'Hi' })).status, 404);
    assert.equal(sends().length, 0);
  });

  await t.test('a reply is sent once, only inside 24 hours of their last message', async () => {
    reset();
    const client = await connected();
    lead(client, '+919876543210');
    await incoming('Hello');
    const contact = row('SELECT id FROM whatsapp_contacts').id, requestId = crypto.randomUUID();
    const reply = more => post({ action: 'reply', client, contact, requestId, text: 'Fees start at ₹999.', ...more });
    assert.equal((await reply({ text: '  ' })).status, 400);
    assert.equal((await ok(await reply())).status, 'sent');
    assert.equal((await ok(await reply())).status, 'sent');
    assert.equal(sends().length, 1);
    assert.deepEqual(sends()[0].body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '+919876543210', biz_opaque_callback_data: `reply:${requestId}`, type: 'text', text: { preview_url: true, body: 'Fees start at ₹999.' } });
    assert.ok(row('SELECT first_response_at FROM leads').first_response_at);

    const provider = row("SELECT provider_id FROM whatsapp_messages WHERE direction='outbound'").provider_id;
    for (const [status, expected] of [['read', 'read'], ['delivered', 'read'], ['sent', 'read'], ['failed', 'read']]) {
      await report(provider, status);
      assert.equal(row("SELECT status FROM whatsapp_messages WHERE direction='outbound'").status, expected);
    }
    sqlite.prepare('UPDATE whatsapp_contacts SET last_inbound_at=?').run(Date.now() - 25 * 3600000);
    assert.equal((await reply({ requestId: crypto.randomUUID() })).status, 409);
    assert.equal(sends().length, 1);
  });

  await t.test('without a subscription only the studio owner can send, and campaigns wait', async () => {
    reset();
    const client = await connected();
    lead(client, '+919876543210', { consent_evidence: `v1; https://x.example; ${widget.WHATSAPP_NOTICE}` });
    await incoming('Hello');
    await ok(await campaign(client, template(client)), 201);
    const razorpay = { ORBIT_RAZORPAY_KEY_ID: 'rzp_test_FakeKey000001', ORBIT_RAZORPAY_KEY_SECRET: 'for-tests-only' };
    Object.assign(globalThis.__waEnv, razorpay);
    try {
      const reply = () => post({ action: 'reply', client, contact: row('SELECT id FROM whatsapp_contacts').id, requestId: crypto.randomUUID(), text: 'Hi' });
      meta.calls = [];
      assert.equal((await reply()).status, 402);
      await engine.processWhatsApp();
      assert.equal(sends().length, 0);
      auth('owner@example.test', 'owner');
      assert.equal((await ok(await reply())).status, 'sent');
      assert.equal(sends().length, 1);
    } finally { for (const key of Object.keys(razorpay)) delete globalThis.__waEnv[key]; }
    await engine.processWhatsApp();
    assert.equal(sends().length, 2, 'The campaign continues once the workspace is open');
  });

  await t.test('an uncertain send waits for review and is never repeated', async () => {
    reset();
    const client = await connected();
    await incoming('Hello');
    const contact = row('SELECT id FROM whatsapp_contacts').id, requestId = crypto.randomUUID();
    meta.send = () => { throw new Error('timeout after submission'); };
    const reply = () => post({ action: 'reply', client, contact, requestId, text: 'Hello there' });
    assert.equal((await ok(await reply())).status, 'needs_review');
    assert.equal((await ok(await reply())).status, 'needs_review');
    await engine.processWhatsApp();
    assert.equal(sends().length, 1);
    await report('wamid.late', 'delivered', { biz_opaque_callback_data: `reply:${requestId}` });
    assert.deepEqual({ ...row("SELECT status,error_code,provider_id FROM whatsapp_messages WHERE direction='outbound'") }, { status: 'delivered', error_code: null, provider_id: 'wamid.late' });
    sqlite.prepare("UPDATE whatsapp_messages SET status='sending',lease_until=1 WHERE direction='outbound'").run();
    await engine.processWhatsApp();
    assert.equal(row("SELECT status FROM whatsapp_messages WHERE direction='outbound'").status, 'needs_review');
    assert.equal(sends().length, 1);
  });

  await t.test('STOP removes a contact from offers and cancels what is queued', async () => {
    reset();
    const client = await connected(), offer = template(client);
    for (let i = 0; i < 3; i++) lead(client, '+91987654321' + i);
    lead(client, '+919876543210', { name: 'Same number' });
    await ok(await campaign(client, offer), 201);
    await incoming('Stop.', { from: '919876543210' });
    assert.equal(row("SELECT COUNT(*) n FROM leads WHERE opted_out_at IS NOT NULL").n, 2, 'every lead with that number');
    await engine.processWhatsApp();
    assert.deepEqual(sends().map(call => call.body.to).sort(), ['+919876543211', '+919876543212']);
    const state = await ok(await get(`?client=${client}`));
    assert.equal(state.audience.total, 2);
    assert.equal(state.audience.optedOut, 1);
    assert.equal(state.campaigns[0].status, 'done');
    const contact = row("SELECT id FROM whatsapp_contacts WHERE phone='+919876543210'").id;
    assert.equal((await post({ action: 'sendTemplate', client, contact, requestId: crypto.randomUUID(), template: offer, values: { offer: 'x' } })).status, 409);
    assert.equal((await post({ action: 'reply', client, contact, requestId: crypto.randomUUID(), text: 'Sorry to see you go' })).status, 409);

    // Turning offers off inside WhatsApp works the same way and can be undone there. A STOP reply can't.
    const preference = (id, state) => event([{ field: 'user_preferences', value: value({ user_preferences: [{ wa_id: id, category: 'marketing_messages', value: state, timestamp: Number(seconds()) }] }) }]);
    await preference('919876543211', 'stop');
    assert.equal((await ok(await get(`?client=${client}`))).audience.total, 1);
    await preference('919876543211', 'resume');
    await preference('919876543210', 'resume');
    assert.equal((await ok(await get(`?client=${client}`))).audience.total, 2);
  });

  await t.test('campaigns reach only people who agreed to offers, once per number', async () => {
    reset();
    const client = await connected(), offer = template(client);
    lead(client, '+919876543210', { name: 'Asha\n  Verma' });
    lead(client, '+919876543210', { created_at: 1 });
    lead(client, '+919876543211', { consent_at: null, consent_evidence: '' });
    lead(client, '+919876543212', { opted_out_at: Date.now() });
    lead(client, '+919876543213', { consent_evidence: `v1; https://x.example; ${widget.WHATSAPP_UPDATES_NOTICE}` });
    lead(client, '+14155550132', { consent_evidence: `v1; https://x.example; ${widget.WHATSAPP_NOTICE}`, status: 'won' });
    lead(client, '');
    const { audience } = await ok(await get(`?client=${client}`));
    assert.deepEqual(audience, { total: 2, statuses: [{ status: 'new', contacts: 1, plusOne: 0 }, { status: 'won', contacts: 1, plusOne: 1 }], optedOut: 1, updatesOnly: 1, plusOne: 1 });
    assert.equal((await campaign(client, offer, { values: {} })).status, 400);
    assert.equal((await campaign(client, offer, { audience: 'lost' })).status, 409);
    assert.equal((await campaign(client, template(client, { status: 'PENDING' }))).status, 409);
    assert.equal((await campaign(client, template(client, { category: 'UTILITY' }))).status, 409);
    const requestId = crypto.randomUUID();
    await ok(await campaign(client, offer, { requestId }), 201);
    await ok(await campaign(client, offer, { requestId }), 201);
    assert.equal((await campaign(client, offer)).status, 409, 'one campaign sends at a time');
    await engine.processWhatsApp();
    await engine.processWhatsApp();
    assert.deepEqual(sends().map(call => call.body.to).sort(), ['+14155550132', '+919876543210']);
    const sent = sends().find(call => call.body.to === '+919876543210').body;
    assert.deepEqual(sent.template.components, [{ type: 'body', parameters: [{ type: 'text', parameter_name: 'name', text: 'Asha Verma' }, { type: 'text', parameter_name: 'offer', text: '20% off' }] }]);
    const state = await ok(await get(`?client=${client}`));
    assert.deepEqual([state.campaigns.length, state.campaigns[0].status, state.campaigns[0].total, state.campaigns[0].sent], [1, 'done', 2, 2]);
    assert.equal(state.totals.sent, 2);
    assert.ok(!JSON.stringify(state).includes('+919876543'), 'the summary holds no contact numbers');
  });

  await t.test('opt-in is checked again just before sending', async () => {
    reset();
    const client = await connected(), offer = template(client);
    lead(client, '+919876543210');
    lead(client, '+919876543211');
    await ok(await campaign(client, offer), 201);
    sqlite.prepare("UPDATE leads SET opted_out_at=? WHERE phone='+919876543210'").run(Date.now());
    sqlite.prepare("UPDATE leads SET consent_at=NULL WHERE phone='+919876543211'").run();
    await engine.processWhatsApp();
    assert.equal(sends().length, 0);
    assert.deepEqual(sqlite.prepare('SELECT error_code FROM whatsapp_messages ORDER BY error_code').all().map(item => item.error_code), ['no_permission', 'opted_out']);
  });

  await t.test('account problems pause a campaign until someone resumes it', async () => {
    reset();
    const client = await connected(), offer = template(client);
    for (let i = 0; i < 20; i++) lead(client, '+9198765432' + String(i).padStart(2, '0'));
    const { id } = await ok(await campaign(client, offer), 201);
    meta.send = () => failure(131042);
    await engine.processWhatsApp();
    assert.equal(sends().length, 15);
    let state = await ok(await get(`?client=${client}`));
    assert.deepEqual([state.connection.status, state.connection.error_code, state.campaigns[0].status, state.campaigns[0].waiting, state.campaigns[0].failed], ['attention', 'payment', 'paused', 20, 0]);
    await engine.processWhatsApp();
    assert.equal(sends().length, 15);
    assert.equal((await post({ action: 'changeCampaign', client, id, change: 'resume' })).status, 409);
    meta.send = null;
    await ok(await post({ action: 'refresh', client }));
    await engine.processWhatsApp();
    assert.equal(sends().length, 15, 'fixing the account does not restart it');
    await ok(await post({ action: 'changeCampaign', client, id, change: 'resume' }));
    await engine.processWhatsApp();
    await ok(await post({ action: 'changeCampaign', client, id, change: 'pause' }));
    await engine.processWhatsApp();
    assert.equal(sends().length, 30);
    await ok(await post({ action: 'changeCampaign', client, id, change: 'cancel' }));
    state = await ok(await get(`?client=${client}`));
    assert.deepEqual([state.campaigns[0].status, state.campaigns[0].sent, state.campaigns[0].waiting], ['cancelled', 15, 0]);
    assert.equal((await post({ action: 'changeCampaign', client, id, change: 'resume' })).status, 409);
  });

  await t.test('rate limits retry later, refusals explain themselves and old campaigns do not restart', async () => {
    reset();
    const client = await connected(), offer = template(client);
    lead(client, '+919876543210');
    lead(client, '+919876543211');
    await ok(await campaign(client, offer), 201);
    meta.send = body => body.to.endsWith('0') ? failure(130429) : failure(131049);
    await engine.processWhatsApp();
    await engine.processWhatsApp();
    assert.equal(sends().length, 2);
    const waiting = row("SELECT status,send_at FROM whatsapp_messages WHERE status='retry'");
    assert.ok(waiting.send_at >= Date.now() + 55000);
    const state = await ok(await get(`?client=${client}`));
    assert.deepEqual(state.campaigns[0].reasons, [{ code: '131049', count: 1 }]);
    assert.match(shared.failureReason('131049'), /many offers/);
    sqlite.prepare("UPDATE whatsapp_messages SET send_at=1 WHERE status='retry'").run();
    sqlite.prepare('UPDATE whatsapp_campaigns SET started_at=?').run(Date.now() - 25 * 3600000);
    meta.send = null;
    await engine.processWhatsApp();
    assert.equal(sends().length, 2);
    assert.deepEqual({ ...row('SELECT status,error_code FROM whatsapp_campaigns') }, { status: 'paused', error_code: 'stale' });
  });

  await t.test('the monthly limit covers campaigns and single offers, but not replies or updates', async () => {
    reset();
    const client = await connected(), offer = template(client), update = template(client, { category: 'UTILITY', body: 'Hi {{name}}, your visit is confirmed.' });
    const first = lead(client, '+919876543210');
    lead(client, '+919876543211');
    lead(client, '+919876543212', { status: 'won' });
    lead(client, '+919876543213', { status: 'won' });
    const offers = async () => { const { limit, used, waiting } = (await ok(await get(`?client=${client}`))).offers; return [limit, used, waiting]; };
    assert.deepEqual(await offers(), [1000, 0, 0]);
    sqlite.exec('UPDATE clients SET whatsapp_offer_limit=3');
    assert.match((await ok(await campaign(client, offer), 409)).error, /needs 4 offers, and you have 3 left/);
    assert.equal(row('SELECT COUNT(*) AS n FROM whatsapp_messages').n, 0);
    const { id } = await ok(await campaign(client, offer, { audience: 'won' }), 201);
    await ok(await post({ action: 'changeCampaign', client, id, change: 'pause' }));
    assert.deepEqual(await offers(), [3, 0, 2], 'queued offers hold their place');
    assert.equal((await campaign(client, offer, { audience: 'new' })).status, 409);
    const { contact } = await ok(await post({ action: 'openChat', client, lead: first }));
    const single = { action: 'sendTemplate', client, contact, requestId: crypto.randomUUID(), template: offer, values: { offer: '20% off' } };
    assert.equal((await ok(await post(single))).status, 'sent');
    assert.equal((await ok(await post(single))).status, 'sent', 'a repeated request needs no second place');
    assert.match((await ok(await post({ ...single, requestId: crypto.randomUUID() }), 409)).error, /no offers left this month\. 2 more are held/);
    assert.equal((await ok(await post({ ...single, requestId: crypto.randomUUID(), template: update, values: {} }))).status, 'sent');
    await incoming('Hello');
    assert.equal((await ok(await post({ action: 'reply', client, contact, requestId: crypto.randomUUID(), text: 'Hi' }))).status, 'sent');
    assert.equal(sends().length, 3);
    await ok(await post({ action: 'changeCampaign', client, id, change: 'resume' }));
    await engine.processWhatsApp();
    assert.deepEqual(await offers(), [3, 3, 0]);
    await report(row('SELECT provider_id FROM whatsapp_messages WHERE campaign_id=? LIMIT 1', id).provider_id, 'failed', { errors: [{ code: 131026 }] });
    assert.deepEqual(await offers(), [3, 2, 0], 'an offer WhatsApp could not deliver is given back');
    const day = new Date(Date.now() + 19800000), start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1) - 19800000;
    sqlite.prepare('UPDATE whatsapp_messages SET send_at=?').run(start - 1);
    assert.deepEqual(await offers(), [3, 0, 0], 'a new month starts again');
    sqlite.prepare('UPDATE whatsapp_messages SET send_at=?').run(start);
    assert.deepEqual(await offers(), [3, 2, 0]);
  });

  await t.test('lowering the limit pauses a running campaign', async () => {
    reset();
    const client = await connected(), offer = template(client);
    for (let i = 0; i < 20; i++) lead(client, '+9198765432' + String(i).padStart(2, '0'));
    const { id } = await ok(await campaign(client, offer), 201);
    await engine.processWhatsApp();
    sqlite.exec('UPDATE clients SET whatsapp_offer_limit=10');
    await engine.processWhatsApp();
    assert.equal(sends().length, 15);
    assert.deepEqual({ ...row('SELECT status,error_code FROM whatsapp_campaigns') }, { status: 'paused', error_code: 'offers' });
    assert.equal((await post({ action: 'changeCampaign', client, id, change: 'resume' })).status, 409);
    sqlite.exec('UPDATE clients SET whatsapp_offer_limit=20');
    await ok(await post({ action: 'changeCampaign', client, id, change: 'resume' }));
    await engine.processWhatsApp();
    assert.deepEqual([sends().length, row('SELECT status FROM whatsapp_campaigns').status], [20, 'done']);
  });

  await t.test('the admin sees each workspace’s offers and what Meta charged for them', async () => {
    reset();
    const client = await connected(), offer = template(client), quiet = workspace('other@example.test', 'other');
    ['+919876543210', '+919876543211', '+919876543212', '+14155550100', '+919876543213'].forEach(phone => lead(client, phone));
    await ok(await campaign(client, offer), 201);
    await engine.processWhatsApp();
    const sentTo = phone => row('SELECT m.provider_id FROM whatsapp_messages m JOIN whatsapp_contacts k ON k.id=m.contact_id WHERE k.phone=?', phone).provider_id;
    const regular = category => ({ pricing: { billable: true, pricing_model: 'PMP', type: 'regular', category } });
    await report(sentTo('+919876543210'), 'sent', regular('marketing'));
    await report(sentTo('+919876543210'), 'delivered', regular('marketing'));
    await report(sentTo('+919876543210'), 'read');
    await report(sentTo('+919876543211'), 'delivered', regular('utility'));
    await report(sentTo('+919876543212'), 'delivered', { pricing: { billable: false, pricing_model: 'PMP', type: 'free_entry_point', category: 'marketing' } });
    await report(sentTo('+14155550100'), 'delivered', regular('marketing'));
    await report(sentTo('+919876543213'), 'sent', regular('marketing'));
    assert.equal((await get('')).status, 403);
    auth('owner@example.test', 'owner');
    const overview = await ok(await get('')), mine = overview.workspaces.find(item => item.id === client), other = overview.workspaces.find(item => item.id === quiet);
    assert.deepEqual([mine.offers, mine.offer_limit, mine.unpriced, mine.sent], [5, 1000, 1, 5]);
    assert.ok(Math.abs(mine.cost - 0.9781) < 1e-9, 'only delivered, charged messages to India are priced');
    assert.deepEqual([other.offers, other.offer_limit, other.cost, other.unpriced], [0, 1000, 0, 0]);
    assert.ok(Math.abs(overview.totals.cost - mine.cost) < 1e-9);
  });

  await t.test('nothing is sent while WhatsApp is off or the workspace is archived', async () => {
    reset();
    const client = await connected(), offer = template(client);
    lead(client, '+919876543210');
    await ok(await campaign(client, offer), 201);
    for (const change of ['whatsapp_enabled=0', 'whatsapp_enabled=1,active=0']) {
      sqlite.exec(`UPDATE clients SET ${change}`);
      await engine.processWhatsApp();
      assert.equal(sends().length, 0);
    }
    sqlite.exec('UPDATE clients SET active=1');
    await engine.processWhatsApp();
    assert.equal(sends().length, 1);
  });

  await t.test('a new chat starts with an approved template', async () => {
    reset();
    const client = await connected(), note = template(client, { category: 'UTILITY', body: 'Hi {{1}}, your visit is on {{2}} as planned.', format: 'positional' });
    const agreed = lead(client, '+919876543210', { name: 'Meera Nair' });
    lead(client, '+919876543211', { consent_at: null });
    const other = lead(workspace('other@example.test', 'other'), '+919876543212');
    const { people } = await ok(await get(`?client=${client}&view=people`));
    assert.deepEqual(people.map(item => item.id), [agreed]);
    assert.equal((await post({ action: 'openChat', client, lead: other })).status, 404);
    const { contact } = await ok(await post({ action: 'openChat', client, lead: agreed }));
    assert.equal((await ok(await post({ action: 'openChat', client, lead: agreed }))).contact, contact);
    assert.equal((await post({ action: 'reply', client, contact, requestId: crypto.randomUUID(), text: 'Hello' })).status, 409);
    const result = await ok(await post({ action: 'sendTemplate', client, contact, requestId: crypto.randomUUID(), template: note, values: { 1: '{name}', 2: ' 5\nJanuary ' } }));
    assert.equal(result.status, 'sent');
    assert.deepEqual(sends()[0].body.template.components[0].parameters, [{ type: 'text', text: 'Meera Nair' }, { type: 'text', text: '5 January' }]);
    assert.equal(row('SELECT body FROM whatsapp_messages').body, 'Hi Meera Nair, your visit is on 5 January as planned.');
  });

  await t.test('templates go to WhatsApp for review and follow its decisions', async () => {
    reset();
    const client = await connected();
    const draft = (more = {}, headers) => post({ action: 'createTemplate', client, title: 'Diwali Offer!', category: 'MARKETING', language: 'en', header: 'For you', body: 'Hi {{name}}, get {{offer}} until Sunday with us.', examples: { offer: '20% off' }, buttons: [{ type: 'website', text: 'See offers', value: 'https://purple.example/offers' }, { type: 'reply', text: 'Tell me more', value: '' }], ...more }, headers);
    for (const bad of [{ body: '{{name}} hello to you today' }, { body: 'Hi {{Name}} there friend' }, { examples: {} }, { header: 'Line\nbreak' }, { language: 'xx' }, { buttons: [{ type: 'website', text: 'Go', value: 'javascript:alert(1)' }] }]) assert.equal((await draft(bad)).status, 400, JSON.stringify(bad));
    assert.equal(meta.calls.length, 0);
    await ok(await draft(), 201);
    const { body } = meta.calls[0];
    assert.equal(body.name, 'diwali_offer');
    assert.equal(body.parameter_format, 'named');
    assert.deepEqual(body.components.map(item => item.type), ['HEADER', 'BODY', 'FOOTER', 'BUTTONS']);
    assert.equal(body.components[2].text, 'Reply STOP to opt out');
    assert.deepEqual(body.components[3].buttons.map(item => item.type), ['QUICK_REPLY', 'URL']);
    await ok(await draft(), 201);
    assert.equal(meta.calls[1].body.name, 'diwali_offer_2');

    await ok(await draft({ title: 'Call us', buttons: [{ type: 'call', text: 'Call us', value: '(628) 555-0132' }] }, { 'x-orbit-country': 'US' }), 201);
    assert.equal(meta.calls[2].body.components[3].buttons[0].phone_number, '+16285550132');
    assert.equal((await draft({ title: 'Call us', buttons: [{ type: 'call', text: 'Call us', value: '9876543210' }] }, { 'x-orbit-country': 'GB' })).status, 400);

    const decide = (event_, more = {}) => event([{ field: 'message_template_status_update', value: { event: event_, message_template_name: 'diwali_offer', message_template_language: 'en', reason: 'NONE', ...more } }]);
    const saved = () => ({ ...row("SELECT status,reason FROM whatsapp_templates WHERE name='diwali_offer'") });
    await decide('REJECTED', { reason: 'PROMOTIONAL' });
    assert.deepEqual(saved(), { status: 'REJECTED', reason: 'PROMOTIONAL' });
    await decide('APPROVED');
    assert.deepEqual(saved(), { status: 'APPROVED', reason: null });
    await event([{ field: 'message_template_status_update', value: { event: 'DISABLED', message_template_name: 'diwali_offer', message_template_language: 'en' } }], { waba: '444999' });
    assert.equal(saved().status, 'APPROVED', 'another account cannot change it');
    meta.create = () => failure(100, 400, { error_user_msg: 'Message template language is being deleted' });
    assert.equal((await (await draft({ title: 'Third' })).json()).error, 'Message template language is being deleted');

    const id = row("SELECT id FROM whatsapp_templates WHERE name='diwali_offer'").id;
    lead(client, '+919876543210');
    await ok(await campaign(client, id), 201);
    assert.equal((await post({ action: 'deleteTemplate', client, id })).status, 409);
    await engine.processWhatsApp();
    await ok(await post({ action: 'deleteTemplate', client, id }));
    assert.equal((await ok(await get(`?client=${client}`))).templates.some(item => item.id === id), false);
  });

  await t.test('a media template from WhatsApp Manager is listed but cannot be sent', async () => {
    reset();
    const client = await connected();
    meta.remote = [{ id: '6002', name: 'photo_offer', language: 'en', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'See our new menu today.' }] }];
    await ok(await post({ action: 'syncTemplates', client }));
    const [item] = (await ok(await get(`?client=${client}`))).templates;
    assert.equal(item.sendable, 0);
    lead(client, '+919876543210');
    assert.equal((await campaign(client, item.id)).status, 409);
  });

  await t.test('people without a visible number can be answered', async () => {
    reset();
    const client = await connected();
    await event([{ field: 'messages', value: value({ contacts: [{ wa_id: null, user_id: 'IN.123', profile: { name: 'Ravi' } }], messages: [{ id: 'wamid.hidden', from_user_id: 'IN.123', timestamp: seconds(), type: 'text', text: { body: '🙂'.repeat(4000) } }] }) }]);
    assert.equal((await ok(await get(`?client=${client}&view=chats`))).chats[0].name, 'Ravi');
    const contact = row('SELECT id,phone,user_id FROM whatsapp_contacts');
    assert.deepEqual([contact.phone, contact.user_id], [null, 'IN.123']);
    await ok(await post({ action: 'reply', client, contact: contact.id, requestId: crypto.randomUUID(), text: 'Hello' }));
    assert.equal(sends()[0].body.recipient, 'IN.123');
    assert.equal(sends()[0].body.to, undefined);
  });

  await t.test('messages from the phone app and losing access both show up', async () => {
    reset();
    const client = await connected();
    await event([{ field: 'smb_message_echoes', value: value({ message_echoes: [{ id: 'wamid.echo', from: '919876500000', to: '919876543210', timestamp: seconds(), type: 'text', text: { body: 'Typed on the phone' } }] }) }]);
    const state = await ok(await get(`?client=${client}`));
    assert.equal(state.totals.sent, 0);
    assert.equal(state.unread, 0);
    assert.equal((await ok(await get(`?client=${client}&view=chats`))).chats[0].last.direction, 'app');
    await event([{ field: 'account_update', value: { event: 'PARTNER_REMOVED', waba_info: { waba_id: '444001' } } }]);
    assert.deepEqual({ ...row('SELECT status,error_code FROM whatsapp_accounts') }, { status: 'attention', error_code: 'removed' });
  });

  await t.test('received files open only inside their workspace and unsafe types download', async () => {
    reset();
    const client = await connected(), other = workspace('other@example.test', 'other');
    await event([{ field: 'messages', value: value({ messages: [{ id: 'wamid.photo', from: '919876543210', timestamp: seconds(), type: 'image', image: { id: 'media-1', caption: 'My receipt' } }] }) }]);
    const message = row('SELECT id FROM whatsapp_messages').id;
    const open = id => media.GET(new Request(`${origin}/api/whatsapp/media?client=${id}&message=${message}`));
    const photo = await open(client);
    assert.equal(photo.headers.get('content-type'), 'image/jpeg');
    assert.equal(photo.headers.get('content-disposition'), 'inline');
    meta.mime = 'text/html';
    const page = await open(client);
    assert.equal(page.headers.get('content-type'), 'application/octet-stream');
    assert.equal(page.headers.get('content-disposition'), 'attachment');
    auth('other@example.test', 'other');
    assert.equal((await open(client)).status, 403);
    assert.equal((await open(other)).status, 404);
  });
});
