import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const root = new URL('..', import.meta.url);
const sql = new DatabaseSync(':memory:');
sql.exec('PRAGMA foreign_keys=ON');
for (const file of readdirSync(new URL('drizzle/', root)).filter(name => name.endsWith('.sql')).sort()) {
  sql.exec(readFileSync(new URL('drizzle/' + file, root), 'utf8'));
}
function prepare(query) {
  let values = [];
  return {
    bind(...args) { values = args; return this; },
    _all() { return { results: sql.prepare(query).all(...values) }; },
    async first() { return sql.prepare(query).get(...values) || null; },
    async all() { return this._all(); },
    async run() { return { meta: { changes: sql.prepare(query).run(...values).changes } }; },
  };
}
const db = { prepare, async batch(statements) {
  sql.exec('BEGIN');
  try { const out = statements.map(s => s._all()); sql.exec('COMMIT'); return out; }
  catch (err) { sql.exec('ROLLBACK'); throw err; }
} };
globalThis.__brandEnv = { DB: db, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv };
globalThis.__brandHeaders = new Headers();
const built = await build({
  stdin: { contents: `export * as admin from './app/api/admin/route.ts';
export * as logo from './app/api/workspace-logo/route.ts';
export * as theme from './app/api/admin/theme/route.ts';
export * as operations from './app/api/operations/route.ts';
export * as brand from './lib/brand.ts';`, resolveDir: root.pathname },
  bundle: true, write: false, format: 'esm', platform: 'node', target: 'node22',
  plugins: [{ name: 'isolated-platform', setup(b) {
    b.onResolve({ filter: /^(cloudflare:workers|next\/headers|next\/navigation)$/ }, args => ({ path: args.path, namespace: 'test' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, args => ({ loader: 'js', contents: args.path === 'cloudflare:workers' ? 'export const env=globalThis.__brandEnv;'
      : args.path === 'next/headers' ? 'export async function headers(){return globalThis.__brandHeaders;}' : 'export function redirect(){throw Error("Unexpected redirect");}' }));
  } }],
});
const { admin, logo, theme, operations, brand } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

const base = 'https://admin.orbitflow.work';
const as = (email, host = 'app.orbitflow.work') => { globalThis.__brandHeaders = signedIn(sql, email, 'google:' + email, host); };
const owner = () => as('owner@example.test', 'admin.orbitflow.work');
const post = payload => admin.POST(new Request(base + '/api/admin', { method: 'POST', headers: { origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }));
const palette = [{ hex: '#243562', share: 36 }, { hex: '#d3e244', share: 23 }, { hex: '#ed538c', share: 12 }];
const chooseTheme = (image, patch = {}) => theme.POST(new Request(base + '/api/admin/theme', { method: 'POST', headers: { origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ image, palette, behind: 'white', backdrop: 'light', ...patch }) }));
const getLogo = client => logo.GET(new Request(`${base}/api/workspace-logo?client=${client}`));
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const sample = { image: 'data:image/png;base64,' + png, accent: '#1a73e8', base: '#1f3361', highlight: '#ef4d81', mode: 'dark', backdrop: 'light' };
const create = async (patch = {}) => {
  const requestId = crypto.randomUUID();
  const response = await post({ action: 'create', requestId, name: 'Sample Business', email: `${requestId}@example.test`, ...patch });
  return { id: requestId, email: `${requestId}@example.test`, response };
};
const row = client => sql.prepare('SELECT * FROM workspace_brands WHERE client_id=?').get(client);
const lastAction = client => sql.prepare('SELECT action FROM workspace_activity WHERE client_id=? ORDER BY rowid DESC LIMIT 1').get(client).action;

/** A picture made by calling `paint(x, y)` for each pixel. It returns [r, g, b, a]. */
function picture(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
  return { data, width, height };
}
const look = pixels => { const { mode, backdrop } = brand.logoSetting(pixels); return { ...brand.paletteColours(brand.logoPalette(pixels)), mode, backdrop }; };
const inside = (x, y) => x >= 10 && x < 30 && y >= 5 && y < 15;

test('the default colours match the style sheet, so a workspace without a logo never changes', () => {
  const css = readFileSync(new URL('app/workspace.css', root), 'utf8');
  for (const [name, value] of Object.entries({ ...brand.surfaces, ...brand.accents })) {
    assert.equal(css.match(new RegExp(`${name}: (#[0-9a-f]{6});`))?.[1], value, name);
  }
});

for (const mode of ['dark', 'light']) test(`every brand colour gives a ${mode} dashboard that can be read`, () => {
  const colours = ['#000000', '#ffffff', '#8a8f98', '#0a2a66', '#ffeb3b', '#d32f2f', '#00ff00', '#4a148c', '#5d4037'];
  for (let hue = 0; hue < 360; hue += 15) for (const lightness of [15, 35, 50, 65, 85]) {
    const chroma = Math.min(lightness, 100 - lightness) / 100;
    colours.push('#' + [0, 8, 4].map(n => { const k = (n + hue / 30) % 12; return Math.round(255 * (lightness / 100 - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join(''));
  }
  for (const [colour, base] of colours.flatMap(colour => [colour, '#1f3361', '#3b1f12'].map(base => [colour, base]))) for (const highlight of [colour, '#d3f15b']) {
    const chosen = { accent: colour, base, highlight, mode }, theme = brand.brandTheme(chosen), at = name => theme['--ws-' + name];
    for (const [text, behind, least] of [['ink', 'raised', 7], ['muted', 'surface', 4.5], ['muted', 'nav', 4.5], ['soft', 'surface', 7], ['accent', 'raised', 4.5], ['link', 'surface', 4.5], ['ink', 'bg', 7], ['muted', 'bg', 4.5], ['tint-ink', 'tint-hover', 4.5], ['fill-ink', 'fill', 4.5], ['tint-ink', 'tint', 4.5], ['fill', 'surface', mode === 'dark' ? 1.95 : 1.28]]) {
      const ratio = brand.contrast(at(text), at(behind));
      assert.ok(ratio >= least, `${Object.values(chosen)}: ${text} on ${behind} is ${ratio.toFixed(2)}`);
    }
    assert.deepEqual(Object.keys(theme).sort(), Object.keys({ ...brand.surfaces, ...brand.accents }).sort());
    assert.match(brand.brandCss(chosen), /^:root:root\{(--[a-z-]+:#[0-9a-f]{6};?)+\}body\.orbit-ui\{background:#[0-9a-f]{6}\}$/);
  }
  assert.equal(brand.brandTheme({ accent: '#d32f2f', base: '#d32f2f', highlight: '#d32f2f', mode })['--ws-fill'], '#d32f2f', 'a button keeps a brand colour that already works');
});

test('a logo loses its margin, keeps its main colour and gets a plate only when it needs one', () => {
  const blue = [26, 115, 232, 255], clear = [0, 0, 0, 0], white = [255, 255, 255, 255];
  const onClear = picture(40, 20, (x, y) => inside(x, y) ? blue : clear);
  assert.deepEqual(brand.logoBox(onClear), { x: 10, y: 5, width: 20, height: 10 });
  assert.deepEqual(look(onClear), { accent: '#1a73e8', base: '#1a73e8', highlight: '#1a73e8', mode: 'dark', backdrop: 'none' });
  const onWhite = picture(40, 20, (x, y) => inside(x, y) ? blue : white);
  assert.deepEqual(brand.logoBox(onWhite), { x: 10, y: 5, width: 20, height: 10 });
  assert.deepEqual(look(onWhite), { accent: '#1a73e8', base: '#1a73e8', highlight: '#1a73e8', mode: 'light', backdrop: 'light' });
  const icon = picture(40, 20, (x, y) => inside(x, y) ? white : blue);
  assert.deepEqual(brand.logoBox(icon), { x: 0, y: 0, width: 40, height: 20 });
  assert.deepEqual(look(icon), { accent: '#1a73e8', base: '#1a73e8', highlight: '#1a73e8', mode: 'light', backdrop: 'none' });
  const black = picture(40, 20, (x, y) => inside(x, y) ? [10, 10, 10, 255] : clear);
  const pale = picture(40, 20, (x, y) => inside(x, y) ? white : clear), night = picture(40, 20, (x, y) => inside(x, y) ? white : [10, 20, 40, 255]);
  assert.deepEqual([look(black).mode, look(black).backdrop], ['light', 'light']);
  assert.deepEqual([look(pale).mode, look(pale).backdrop], ['dark', 'dark']);
  assert.deepEqual([look(night).mode, look(night).backdrop], ['dark', 'none']);
  assert.deepEqual([['dark', 'light'], ['light', 'light'], ['light', 'dark'], ['dark', 'none']].map(([mode, backdrop]) => brand.logoPlate({ mode, backdrop })), ['light', undefined, 'dark', undefined]);
  // Mostly black text with a small red mark is a red brand.
  assert.equal(look(picture(40, 20, (x, y) => !inside(x, y) ? clear : x < 13 ? [211, 47, 47, 255] : [10, 10, 10, 255])).accent, '#d32f2f');
  assert.equal(brand.logoBox(picture(40, 20, () => clear)), null);
  assert.equal(brand.logoBox(picture(40, 20, () => white)), null);
});

test('a logo on a light sheet is cut out with a margin, and its dark colour goes behind the pages', () => {
  const lime = [204, 218, 79, 255], navy = [31, 51, 97, 255], watermark = [186, 192, 198, 255];
  const logo = picture(200, 200, (x, y) => {
    if (x >= 50 && x < 150 && y >= 80 && y < 130) return y < 105 ? lime : navy;
    if (x >= 5 && x < 40 && y >= 185 && y < 190) return watermark;
    return [231 + (x % 3), 235, 240 - (y % 3), 255];
  });
  assert.deepEqual(brand.logoBox(logo), { x: 44, y: 74, width: 112, height: 62 });
  assert.deepEqual(look(logo), { accent: '#ccda4f', base: '#1f3361', highlight: '#ccda4f', mode: 'light', backdrop: 'light' });
  const theme = brand.brandTheme({ accent: '#ccda4f', base: '#1f3361', highlight: '#ef4d81', mode: 'dark' }), blue = brand.brandTheme({ accent: '#1f3361', base: '#1f3361', highlight: '#ef4d81', mode: 'dark' });
  assert.equal(theme['--ws-fill'], '#ccda4f');
  assert.deepEqual(brand.paletteColours(palette), { accent: '#d3e244', base: '#243562', highlight: '#ed538c' });
  assert.deepEqual(brand.paletteColours([{ hex: '#111111', share: 90 }, { hex: '#eeeeee', share: 10 }]), { accent: '#8a8f98', base: '#8a8f98', highlight: '#8a8f98' });
  assert.equal(theme['--ws-bg'], blue['--ws-bg']);
  assert.equal(theme['--ws-tint'], blue['--ws-tint']);
  brand.whitenSheet(logo);
  const at = (x, y) => [...logo.data.subarray((y * 200 + x) * 4, (y * 200 + x) * 4 + 3)];
  assert.deepEqual([at(3, 3), at(60, 90), at(60, 120)], [[255, 255, 255], lime.slice(0, 3), navy.slice(0, 3)], 'the paper turns white and the artwork keeps its colours');
});

test('the owner adds, changes and removes a logo', async () => {
  owner();
  const plain = await create(), branded = await create({ logo: sample });
  assert.equal(plain.response.status, 201);
  assert.equal(branded.response.status, 201);
  assert.equal(row(plain.id), undefined);
  assert.deepEqual([row(branded.id).accent, row(branded.id).base, row(branded.id).highlight], ['#1a73e8', '#1f3361', '#ef4d81']);
  const { workspaces } = await (await admin.GET(new Request(base + '/api/admin'))).json();
  const listed = id => workspaces.find(item => item.id === id);
  assert.deepEqual([listed(plain.id).accent, listed(plain.id).logo_at], [null, null]);
  assert.deepEqual([listed(branded.id).accent, listed(branded.id).base, listed(branded.id).highlight, listed(branded.id).mode, listed(branded.id).backdrop], ['#1a73e8', '#1f3361', '#ef4d81', 'dark', 'light']);
  assert.equal('image' in listed(branded.id), false, 'lists must not carry the picture');

  assert.equal((await post({ action: 'rename', client: branded.id, name: 'New Name' })).status, 200);
  assert.equal(row(branded.id).accent, '#1a73e8', 'a new name keeps the logo');
  assert.equal(lastAction(branded.id), 'workspace_renamed');
  assert.equal((await post({ action: 'rename', client: branded.id, name: 'New Name', logo: { ...sample, accent: '#d32f2f', mode: 'light' } })).status, 200);
  assert.deepEqual([row(branded.id).accent, row(branded.id).mode], ['#d32f2f', 'light']);
  assert.equal(lastAction(branded.id), 'logo_updated');
  assert.equal((await post({ action: 'rename', client: branded.id, name: 'New Name', logo: null })).status, 200);
  assert.equal(row(branded.id), undefined);
  assert.equal(lastAction(branded.id), 'logo_removed');
});

test('a wrong file is refused and nothing is saved', async () => {
  owner();
  for (const logo of [
    { ...sample, image: 'data:image/svg+xml;base64,' + Buffer.from('<svg onload="alert(1)"/>').toString('base64') },
    { ...sample, image: 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64') },
    { ...sample, image: 'https://example.test/logo.png' },
    { ...sample, image: sample.image + 'A'.repeat(brand.LOGO_LIMIT) },
    { ...sample, accent: 'red;}body{display:none' },
    { ...sample, base: '#fff' },
    { ...sample, highlight: undefined },
    { ...sample, backdrop: 'grey' },
    { ...sample, mode: 'blue' },
    { ...sample, mode: undefined },
  ]) {
    const { id, response } = await create({ logo });
    assert.equal(response.status, 400);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM clients WHERE id=?').get(id).n, 0);
  }
});

test('only people of the workspace can open its logo, also while it is locked', async () => {
  owner();
  const mine = await create({ logo: sample }), other = await create({ logo: sample }), plain = await create();
  const response = await getLogo(mine.id);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.match(response.headers.get('cache-control'), /^private, max-age/);
  assert.equal(Buffer.from(await response.arrayBuffer()).toString('base64'), png);
  assert.equal((await getLogo(plain.id)).status, 404);
  assert.equal((await getLogo('nothing')).status, 400);

  as(mine.email);
  assert.equal((await getLogo(mine.id)).status, 200);
  assert.equal((await getLogo(other.id)).status, 403);
  const { clients } = await (await operations.GET(new Request('https://app.orbitflow.work/api/operations'))).json();
  assert.deepEqual(clients.map(item => [item.id, item.accent, item.base, item.highlight, item.mode, item.backdrop]), [[mine.id, '#1a73e8', '#1f3361', '#ef4d81', 'dark', 'light']]);
  assert.equal((await post({ action: 'rename', client: mine.id, name: 'Sample Business', logo: null })).status, 403);
  assert.ok(row(mine.id));

  Object.assign(globalThis.__brandEnv, { ORBIT_RAZORPAY_KEY_ID: 'rzp_test_sample', ORBIT_RAZORPAY_KEY_SECRET: 'sample', ORBIT_RAZORPAY_WEBHOOK_SECRET: 'sample' });
  assert.equal((await operations.GET(new Request(`https://app.orbitflow.work/api/operations?client=${mine.id}`))).status, 402);
  assert.equal((await getLogo(mine.id)).status, 200);

  globalThis.__brandHeaders = new Headers();
  assert.equal((await getLogo(mine.id)).status, 401);
});

test('Gemini chooses the theme, and only a real set of colours is used', async t => {
  const calls = [], answers = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return typeof next === 'number' ? new Response('{}', { status: next }) : Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(next) }] } }] });
  });
  const good = { analysis: 'Navy name, lime and pink symbol.', mode: 'light', background: '#243562', button: '#d3e244', highlight: '#ed538c' }, chosen = { mode: 'light', accent: '#d3e244', base: '#243562', highlight: '#ed538c' };
  const ask = async (...next) => { calls.length = 0; answers.splice(0, answers.length, ...next); const response = await chooseTheme(sample.image); return [response.status, (await response.json()).theme, calls.length]; };
  owner();
  delete globalThis.__brandEnv.ORBIT_GEMINI_KEY;
  assert.deepEqual(await ask(good), [200, null, 0]);
  globalThis.__brandEnv.ORBIT_GEMINI_KEY = 'sample-key';
  assert.deepEqual(await ask(good), [200, chosen, 1]);
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-[a-z0-9.-]+:generateContent$/);
  assert.equal(calls[0].headers['x-goog-api-key'], 'sample-key');
  assert.deepEqual(calls[0].body.contents[0].parts[0].inlineData, { mimeType: 'image/png', data: png });
  assert.deepEqual(calls[0].body.generationConfig.responseSchema.properties.button.enum, ['#243562', '#d3e244', '#ed538c']);
  assert.deepEqual(calls[0].body.generationConfig.responseSchema.properties.mode.enum, ['light', 'dark']);
  assert.match(calls[0].body.contents[0].parts[1].text, /drawn on white.*dark and hard to see/);
  assert.match(calls[0].body.contents[0].parts[1].text, /#243562 \(36%\), #d3e244 \(23%\)/);
  assert.deepEqual(await ask(503, good), [200, chosen, 2]);
  assert.notEqual(calls[0].url, calls[1].url, 'a busy model is followed by another one');
  assert.deepEqual(await ask(429, 503, good), [200, chosen, 3]);
  assert.deepEqual(await ask({ ...good, button: '#ff0000' }, good), [200, chosen, 2]);
  assert.deepEqual(await ask(new Error('timeout'), { ...good, background: 'red;}body{display:none' }, 503), [200, null, 3]);
  assert.deepEqual(await ask({ ...good, mode: 'grey' }, good), [200, chosen, 2]);
  answers.push(good);
  await chooseTheme(sample.image, { palette: [{ hex: '#ffffff', share: 60 }, { hex: '#0f766e', share: 40 }] });
  assert.deepEqual(calls.at(-3).body.generationConfig.responseSchema.properties.button.enum, ['#0f766e'], 'a white button is not a brand colour');
  assert.equal((await chooseTheme('https://example.test/logo.png')).status, 400);
  assert.equal((await chooseTheme(sample.image, { behind: 'paper' })).status, 400);
  calls.length = 0;
  as('client@example.test');
  assert.equal((await chooseTheme(sample.image)).status, 403);
  globalThis.__brandHeaders = new Headers();
  assert.equal((await chooseTheme(sample.image)).status, 401);
  assert.equal(calls.length, 0);
});
