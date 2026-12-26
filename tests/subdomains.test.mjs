import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { googleEnv, signedIn } from './google-session.mjs';

const db = new DatabaseSync(':memory:');
for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()) {
  db.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
}
const activeClient = '11111111-1111-4111-8111-111111111111';
const inactiveClient = '22222222-2222-4222-8222-222222222222';
db.prepare('INSERT INTO clients(id,name,intake_key_hash,active,created_at) VALUES(?,?,?,?,?)').run(activeClient, 'Client demo', 'test-hash', 1, 1);
db.prepare('INSERT INTO clients(id,name,intake_key_hash,active,created_at) VALUES(?,?,?,?,?)').run(inactiveClient, 'Archived example', 'test-hash', 0, 1);
db.prepare('UPDATE clients SET whatsapp_enabled=1 WHERE id=?').run(activeClient);
db.prepare('INSERT INTO memberships(id,client_id,email,user_id,active,created_at) VALUES(?,?,?,?,?,?)')
  .run('active-member', activeClient, 'client@example.test', 'client-test-id', 1, 1);
db.prepare('INSERT INTO memberships(id,client_id,email,user_id,active,created_at) VALUES(?,?,?,?,?,?)')
  .run('inactive-member', inactiveClient, 'archived@example.test', 'archived-id', 1, 1);
globalThis.__subdomainDb = { prepare(query) {
  const statement = (...args) => ({
    async all() { return { results: db.prepare(query).all(...args).map(row => ({ ...row })) }; },
    async first() { return db.prepare(query).get(...args) ?? null; },
    async run() { return { meta: { changes: db.prepare(query).run(...args).changes } }; },
  });
  return { bind: statement, ...statement() };
}, async batch(statements) { return Promise.all(statements.map(item => item.all())); } };

globalThis.__subdomainEnv = { DB: globalThis.__subdomainDb, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv };

registerHooks({resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') return {
    url: 'data:text/javascript,export const env = globalThis.__subdomainEnv;',
    shortCircuit: true,
  };
  return next(specifier, context);
}});
const { default: worker } = await import('../dist/server/index.js');
const env = { ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) } };
const ctx = { waitUntil() {}, passThroughOnException() {} };
const owner = { email: 'owner@example.test', id: 'owner-test-id' };
const client = { email: 'client@example.test', id: 'client-test-id' };
// A session belongs to one host, so each request signs in on the host it opens.
const request = (host, path = '/', { email, id, ...headers } = {}, options = {}) => worker.fetch(new Request('https://' + host + path, {
  ...options, headers: { accept: 'text/html', ...(email ? Object.fromEntries(signedIn(db, email, id, host)) : {}), ...headers },
}), env, ctx);
const privateResponse = response => {
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
};

test('only a Google session signs people in; ChatGPT identity headers are ignored', async () => {
  const forged = { 'oai-authenticated-user-email': 'owner@example.test', 'oai-authenticated-user-id': 'owner-test-id' };
  for (const host of ['admin.orbitflow.work', 'app.orbitflow.work']) {
    const response = await request(host, '/', forged);
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get('location'), 'https://' + host).pathname, '/login');
  }
  assert.equal((await request('admin.orbitflow.work', '/api/studio/enquiries', forged)).status, 403);
  assert.equal((await request('admin.orbitflow.work', '/api/admin/export', forged)).status, 401);
  const login = await (await request('app.orbitflow.work', '/login')).text();
  assert.match(login, /Continue with Google/);
  assert.doesNotMatch(login, /ChatGPT/);
});

test('the scheduled handler runs the calling queue and records a heartbeat', async () => {
  const work = [];
  await worker.scheduled({ cron: '*/5 * * * *' }, env, { ...ctx, waitUntil: promise => work.push(promise) });
  assert.equal(work.length, 1);
  await work[0];
  assert.ok(db.prepare("SELECT expires_at FROM rate_limits WHERE key='voice-runner-heartbeat'").get().expires_at > Date.now());
});

test('marketing lives on www and the apex preserves campaign parameters when redirecting', async () => {
  const redirect = await request('orbitflow.work', '/?utm_source=launch');
  assert.equal(redirect.status, 307);
  assert.equal(redirect.headers.get('location'), 'https://www.orbitflow.work/?utm_source=launch');
  const response = await request('www.orbitflow.work');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /id="hero-title"/);
  assert.match(html, /href="https:\/\/app\.orbitflow\.work"/);
  assert.match(html, /rel="canonical"[^>]*www\.orbitflow\.work/);
  for (const path of ['/privacy', '/terms', '/refunds']) {
    for (const host of ['orbitflow.work', 'app.orbitflow.work']) {
      assert.equal((await request(host, path)).headers.get('location'), 'https://www.orbitflow.work' + path);
    }
    assert.match(await (await request('www.orbitflow.work', '/sitemap.xml')).text(), new RegExp(`<loc>https://www.orbitflow.work${path}</loc>`));
  }
});

test('both workspace roots require sign-in with a relative return to their own root', async () => {
  for (const host of ['admin.orbitflow.work', 'app.orbitflow.work']) {
    const response = await request(host);
    assert.equal(response.status, 307);
    const location = new URL(response.headers.get('location'), 'https://' + host);
    assert.equal(location.hostname, host);
    assert.equal(location.pathname, '/login');
    assert.equal(location.searchParams.get('return_to'), '/');
    privateResponse(response);
  }
});

test('the admin root renders the owner dashboard and rejects a client identity', async () => {
  const response = await request('admin.orbitflow.work', '/', owner);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /class="admin-layout"/);
  assert.match(html, /New workspace/);
  assert.match(html, /Daily website traffic/);
  assert.match(html, /Inbox/);
  assert.match(html, /Help &amp; Support/);
  assert.match(html, /Archived workspaces/);
  for (const label of ['Subscribed clients', 'Without a subscription', 'Total revenue']) assert.ok(html.includes(label));
  assert.doesNotMatch(html, /CLIENT PORTAL/);
  assert.doesNotMatch(html, /id="hero-title"/);
  privateResponse(response);
  for (const path of ['/', '/portal']) {
    const forbidden = await request('admin.orbitflow.work', path, client);
    assert.equal(forbidden.status,307);
    assert.equal(forbidden.headers.get("location"),"https://app.orbitflow.work/");
    privateResponse(forbidden);
  }
});

test('the app root renders the client dashboard without a marketing hero', async () => {
  const response = await request('app.orbitflow.work', '/', client);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<strong>Client portal<\/strong>/);
  assert.match(html, /<span>Enquiry inbox<\/span>/);
  assert.doesNotMatch(html, /class="admin-layout"/);
  assert.match(html, /href="\/logout"/);
  assert.doesNotMatch(html, /id="hero-title"/);
  privateResponse(response);
});

test('the client menu shows only the tabs the owner approved, and the removed pages stay removed', async () => {
  // The owner removed Admissions, Team, Operations and CSV campaigns twice. Ask before adding a tab here.
  const approved = ['Enquiry inbox', 'WhatsApp', 'AI tracking', 'AI calling'];
  const owner = { email: 'owner@example.test', id: 'owner-id' };
  for (const identity of [client, owner]) {
    for (const path of ['/', '/whatsapp', '/tracking', '/calling', '/subscription']) {
      const html = await (await request('app.orbitflow.work', path, identity)).text();
      const menu = html.match(/<nav class="workspace-tabs"[\s\S]*?<\/nav>/)?.[0] || '';
      const tabs = [...menu.matchAll(/<span>([^<]+)<\/span>/g)].map(([, title]) => title);
      if (path === '/') assert.ok(tabs.includes('Enquiry inbox'));
      assert.deepEqual(tabs.filter(title => !approved.includes(title)), [], `${path} shows an unapproved tab`);
      assert.doesNotMatch(html, />CSV campaigns</);
    }
    for (const path of ['/team', '/portal/advanced']) {
      assert.equal((await request('app.orbitflow.work', path, identity)).status, 404, `${path} should not exist`);
    }
  }
});

test('signed-in users without an active workspace see onboarding and access help', async () => {
  const newcomer = { email: 'new@example.test', id: 'new-id' };
  const archived = { email: 'archived@example.test', id: 'archived-id' };
  for (const identity of [newcomer, archived]) {
    for (const [host, path] of [['app.orbitflow.work', '/'], ['www.orbitflow.work', '/portal'], ['app.orbitflow.work', '/tracking'], ['app.orbitflow.work', '/calling'], ['app.orbitflow.work', '/subscription'], ['app.orbitflow.work', '/whatsapp']]) {
      const response = await request(host, path, identity);
      assert.equal(response.status, 200);
      privateResponse(response);
      const html = await response.text();
      assert.match(html, /You don’t have an active workspace/);
      assert.match(html, /Contact our team to get onboarded/);
      assert.match(html, /Contact our team<\/button>/);
      assert.match(html, /sign-in email so the team can reply/);
      assert.doesNotMatch(html, /data-workspace-nav|Archived example|Follow-ups due/);
    }
  }
});

test('AI calling requires sign-in and keeps its rendered workspace private',async()=>{
  const signedOut=await request('app.orbitflow.work','/calling');
  assert.equal(signedOut.status,307);
  assert.equal(new URL(signedOut.headers.get('location'),'https://app.orbitflow.work').searchParams.get('return_to'),'/calling');
  privateResponse(signedOut);
  const signedIn=await request('app.orbitflow.work','/calling',client);
  assert.equal(signedIn.status,200);
  assert.match(await signedIn.text(),/AI calling/);
  privateResponse(signedIn);
});

test('the subscription page is private and only the owner can preview unfinished states', async () => {
  const page = `/subscription?client=${activeClient}`;
  const signedOut = await request('app.orbitflow.work', page);
  assert.equal(signedOut.status, 307);
  assert.equal(new URL(signedOut.headers.get('location'), 'https://app.orbitflow.work').searchParams.get('return_to'), page);
  privateResponse(signedOut);
  const read = async (path, identity) => {
    const response = await request('app.orbitflow.work', path, identity);
    assert.equal(response.status, 200);
    privateResponse(response);
    return response.text();
  };
  for (const preview of ['', '&preview=active', '&preview=locked', '&preview=toString']) {
    const html = await read(page + preview, client);
    assert.match(html, /Client demo doesn’t have a subscription yet/);
    assert.match(html, /<nav class="workspace-tabs"/);
    assert.match(html, /Subscribe to (?:<!-- -->)?Basic<\/button>/);
    assert.match(html, /₹2,999<\/strong><span> \/ (?:<!-- -->)?month/);
    const [basic, premium] = html.match(/<section class="ws-panel sub-plan.*?<\/section>/gs);
    assert.match(basic, /<h3>AI tracking<\/h3>/);
    assert.match(basic, /<h3>WhatsApp marketing<\/h3>/);
    assert.doesNotMatch(basic, /AI calling/);
    assert.match(premium, /<h3>AI calling<\/h3>/);
    assert.match(html, /₹5,999/);
    assert.match(html, /<button[^>]*disabled=""[^>]*>Coming soon<\/button>/);
  }
  assert.match(await read(page + '&preview=active', owner), /has an active subscription/);
  assert.match(await read(page + '&preview=pending', owner), /tries again once a day, up to 3 times/);
  assert.match(await read(page + '&preview=paused', owner), /Autopay is paused in your UPI app/);
  assert.match(await read(page + '&preview=ending', owner), /nothing more will be charged/);
  assert.match(await read(page + '&preview=failed', owner), /all 3 retries failed/);
  const locked = await read(page + '&preview=locked', owner);
  assert.match(locked, /Subscribe to open your workspace/);
  assert.doesNotMatch(locked, /<nav class="workspace-tabs"/);
});

test('prices follow the country that Cloudflare reports, not what the visitor claims', async () => {
  const read = async (country, headers = {}) => {
    const visit = new Request(`https://app.orbitflow.work/subscription?client=${activeClient}`, { headers: { cookie: signedIn(db, client.email, client.id, 'app.orbitflow.work').get('cookie'), ...headers } });
    if (country) Object.defineProperty(visit, 'cf', { value: { country } });
    return (await worker.fetch(visit, env, ctx)).text();
  };
  for (const [country, basic, premium] of [['US', '\\$49', '\\$99'], ['GB', '£39', '£79'], ['IE', '€45', '€89'], ['IN', '₹2,999', '₹5,999']]) {
    const html = await read(country, { 'x-orbit-country': 'IN' });
    for (const price of [basic, premium]) assert.match(html, new RegExp(`<strong>${price}</strong>`));
    assert.equal(/Payment opens soon/.test(html), country !== 'IN');
  }
  assert.match(await read('', { 'x-orbit-country': 'US' }), /₹2,999/);
});

test('the public page shows prices in the visitor’s currency', async () => {
  for (const [country, basic, premium, currency] of [['US', '$49', '$99', 'US dollars'], ['AU', '$49', '$99', 'US dollars'], ['GB', '£39', '£79', 'British pounds'], ['DE', '€45', '€89', 'euros'], ['IN', '₹2,999', '₹5,999', 'Indian rupees']]) {
    const visit = new Request('https://www.orbitflow.work/', { headers: { accept: 'text/html' } });
    Object.defineProperty(visit, 'cf', { value: { country } });
    const html = await (await worker.fetch(visit, env, ctx)).text();
    for (const text of [`<strong>${basic}</strong>`, `<strong>${premium}</strong>`, currency]) assert.ok(html.includes(text), `${country}: ${text}`);
  }
});

test('every client page links to the subscription page', async () => {
  for (const path of ['/tracking', '/calling', '/whatsapp']) {
    const html = await (await request('app.orbitflow.work', `${path}?client=${activeClient}`, client)).text();
    assert.match(html, /href="\/subscription[?"]/);
  }
});

test('changing the workspace ID in the address opens a workspace the signed-in user belongs to', async () => {
  const otherClient = '33333333-3333-4333-8333-333333333333';
  db.prepare('INSERT INTO clients(id,name,intake_key_hash,active,created_at) VALUES(?,?,?,?,?)').run(otherClient, 'Another business', 'test-hash', 1, 0);
  db.prepare('INSERT INTO memberships(id,client_id,email,user_id,active,created_at) VALUES(?,?,?,?,?,?)').run('other-member', otherClient, 'other@example.test', 'other-id', 1, 1);
  try {
    for (const [host, path] of [['app.orbitflow.work', '/'], ['www.orbitflow.work', '/portal'], ...['/tracking', '/calling', '/whatsapp', '/subscription'].map(path => ['app.orbitflow.work', path])]) {
      const own = `${path}?client=${activeClient}`;
      for (const query of [`client=${otherClient}`, `client=${inactiveClient}`, `client=${activeClient.slice(0, -1)}2`, `client=${activeClient}x`, 'client=', `client=${activeClient}&client=${otherClient}`]) {
        const changed = await request(host, `${path}?${query}`, client);
        assert.equal(changed.status, 307, path + '?' + query);
        const location = new URL(changed.headers.get('location'), 'https://' + host);
        assert.equal(location.hostname + location.pathname + location.search, host + own);
        privateResponse(changed);
        assert.doesNotMatch(await changed.text(), /Another business/);
      }
      const opened = await request(host, own, client);
      assert.equal(opened.status, 200);
      assert.doesNotMatch(await opened.text(), /Another business/);
      assert.equal((await request(host, path, client)).status, 200);
      const signedOut = await request(host, `${path}?client=${otherClient}`);
      assert.equal(new URL(signedOut.headers.get('location'), 'https://' + host).pathname, '/login');
      assert.equal((await request(host, `${path}?client=${otherClient}`, owner)).status, path === '/whatsapp' ? 307 : 200);
    }
  } finally {
    db.prepare('DELETE FROM memberships WHERE client_id=?').run(otherClient);
    db.prepare('DELETE FROM clients WHERE id=?').run(otherClient);
  }
});

test('WhatsApp marketing requires sign-in and stays private', async () => {
  const signedOut = await request('app.orbitflow.work', '/whatsapp');
  assert.equal(signedOut.status, 307);
  privateResponse(signedOut);
  const signedIn = await request('app.orbitflow.work', '/whatsapp', client);
  assert.match(await signedIn.text(), /<h1>WhatsApp<\/h1>/);
  privateResponse(signedIn);
  const enabled = db.prepare('UPDATE clients SET whatsapp_enabled=? WHERE id=?');
  const navigation = async () => (await (await request('app.orbitflow.work', `/tracking?client=${activeClient}`, client)).text()).match(/<nav class="workspace-tabs".*?<\/nav>/s)[0];
  assert.match(await navigation(), />WhatsApp</);
  enabled.run(0, activeClient);
  try {
    assert.doesNotMatch(await navigation(), />WhatsApp</);
    for (const identity of [client, owner]) {
      const off = await request('app.orbitflow.work', `/whatsapp?client=${activeClient}`, identity);
      assert.equal(off.status, 307);
      assert.equal(new URL(off.headers.get('location')).href, `https://app.orbitflow.work/?client=${activeClient}`);
      privateResponse(off);
    }
  } finally { enabled.run(1, activeClient); }
});

test('workspace navigation shows only the features enabled for that workspace', async () => {
  const navigation = async path => {
    const html = await (await request('app.orbitflow.work', `${path}?client=${activeClient}`, client)).text();
    return html.match(/<nav class="workspace-tabs".*?<\/nav>/s)[0];
  };
  const calling = db.prepare('INSERT INTO voice_settings(client_id,admin_enabled,updated_by,updated_at) VALUES(?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET admin_enabled=excluded.admin_enabled');
  const tracking = db.prepare('UPDATE clients SET tracking_enabled=? WHERE id=?');
  try {
    assert.match(await navigation('/tracking'), />AI tracking</);
    assert.doesNotMatch(await navigation('/tracking'), />AI calling</);
    calling.run(activeClient, 1, 'test', 1);
    assert.match(await navigation('/tracking'), />AI calling</);
    calling.run(activeClient, 0, 'test', 1);
    assert.doesNotMatch(await navigation('/tracking'), />AI calling</);
    calling.run(activeClient, 1, 'test', 1);
    tracking.run(0, activeClient);
    assert.match(await navigation('/calling'), />AI calling</);
    assert.doesNotMatch(await navigation('/calling'), />AI tracking</);
  } finally {
    db.prepare('DELETE FROM voice_settings WHERE client_id=?').run(activeClient);
    tracking.run(1, activeClient);
  }
});

test('signed-out pages stay accessible and private routes cannot be selected by a spoofed host header', async () => {
  const signedOut = await request('app.orbitflow.work', '/signed-out');
  assert.equal(signedOut.status, 200);
  assert.match(await signedOut.text(), /signed out/);
  privateResponse(signedOut);
  const spoof = await request('admin.orbitflow.work', '/', { ...client, 'x-orbit-site-host': 'www.orbitflow.work', 'x-forwarded-host': 'www.orbitflow.work' });
  assert.equal(spoof.status,307);
  assert.equal(spoof.headers.get("location"),"https://app.orbitflow.work/");
  const marketing = await request('www.orbitflow.work', '/', { 'x-orbit-site-host': 'admin.orbitflow.work' });
  assert.match(await marketing.text(), /id="hero-title"/);
});

test('subdomain aliases preserve queries and existing path URLs remain usable during DNS setup', async () => {
  for (const [host, path] of [['app.orbitflow.work', '/portal'], ['admin.orbitflow.work', '/studio']]) {
    const response = await request(host, path + '?tab=leads');
    assert.equal(response.status, 307);
    assert.equal(response.headers.get('location'), 'https://' + host + '/?tab=leads');
  }
  const legacy = await request('www.orbitflow.work', '/studio', owner);
  assert.match(await legacy.text(), /class="admin-layout"/);
});

test('workspace robots exclude all pages and only www publishes marketing URLs', async () => {
  for (const host of ['admin.orbitflow.work', 'app.orbitflow.work']) {
    assert.equal(await (await request(host, '/robots.txt')).text(), 'User-agent: *\nDisallow: /\n');
    assert.doesNotMatch(await (await request(host, '/sitemap.xml')).text(), /<loc>/);
  }
  const robots = await (await request('www.orbitflow.work', '/robots.txt')).text();
  assert.match(robots, /Disallow: \/portal/);
  assert.match(robots, /Sitemap: https:\/\/www.orbitflow.work\/sitemap.xml/);
});

test('API requests stay on the submitted origin and owner checks protect inbox reads and writes', async () => {
  for (const host of ['orbitflow.work', 'www.orbitflow.work', 'admin.orbitflow.work', 'app.orbitflow.work']) {
    for (const identity of [{}, client]) {
      assert.equal((await request(host, '/api/studio/enquiries', identity)).status, 403);
    }
    const mutation = await request(host, '/api/studio/enquiries', { ...client, 'content-type': 'application/json' }, { method: 'PATCH', body: '{}' });
    assert.equal(mutation.status, 403);
    assert.equal(mutation.headers.get('location'), null);
  }
  const crossOrigin = await request('admin.orbitflow.work', '/api/studio/enquiries', { ...owner, origin: 'https://www.orbitflow.work', 'content-type': 'application/json' }, { method: 'PATCH', body: '{}' });
  assert.equal(crossOrigin.status, 403);
});
