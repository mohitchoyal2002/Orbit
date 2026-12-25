import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { googleEnv, signedIn } from './google-session.mjs';

const migrated = () => {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()) {
    database.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'));
  }
  return database;
};
const sqlite = migrated();
const statement = (query, values = []) => ({
  bind: (...bound) => statement(query, bound),
  async all() { return { results: sqlite.prepare(query).all(...values).map(row => ({ ...row })) }; },
  async first() { return sqlite.prepare(query).get(...values) ?? null; },
});
globalThis.__exportEnv = { DB: { prepare: statement }, ORBIT_ADMIN_EMAIL: 'owner@example.test', ...googleEnv };
globalThis.__exportHeaders = new Headers();
const bundle = await build({
  stdin: { contents: 'export * from "./app/api/admin/export/route.ts";', resolveDir: new URL('..', import.meta.url).pathname },
  bundle: true, write: false, format: 'esm', platform: 'node', tsconfig: 'tsconfig.json',
  plugins: [{ name: 'platform', setup(b) {
    b.onResolve({ filter: /^(cloudflare:workers|next\/headers|next\/navigation)$/ }, args => ({ path: args.path, namespace: 'test' }));
    b.onLoad({ filter: /.*/, namespace: 'test' }, args => ({ contents: args.path === 'cloudflare:workers' ? 'export const env=globalThis.__exportEnv;'
      : args.path === 'next/headers' ? 'export async function headers(){return globalThis.__exportHeaders;}' : 'export function redirect(){throw Error("Unexpected redirect");}' }));
  } }],
});
const { GET } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const tables = database => database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => row.name);
const rows = (database, table) => database.prepare(`SELECT rowid AS position,* FROM "${table}" ORDER BY rowid`).all().map(({ position, ...row }) => row);
const skipped = ['google_auth_flows', 'google_auth_sessions', 'rate_limits'];

test('only the owner can export the database', async () => {
  assert.equal((await GET()).status, 401);
  globalThis.__exportHeaders = signedIn(sqlite, 'client@example.test', 'google:client');
  const refused = await GET();
  assert.equal(refused.status, 403);
  assert.doesNotMatch(await refused.text(), /INSERT/);
});

test('an export restores every row exactly into a database with the same migrations', async () => {
  const names = ["O'Brien & sons; DROP TABLE clients;--", 'श्रिफल 🙂', 'two\nlines\t"quoted"', ''];
  names.forEach((name, i) => sqlite.prepare('INSERT INTO clients(id,name,intake_key_hash,active,created_at) VALUES(?,?,?,?,?)').run('client-' + i, name, 'hash', i % 2, 1766600000000 + i));
  sqlite.prepare("INSERT INTO memberships(id,client_id,email,user_id,created_at) VALUES('m','client-0','client@example.test',NULL,1)").run();
  const lead = sqlite.prepare('INSERT INTO leads(id,client_id,external_ref,payload_hash,name,email,created_at,updated_at) VALUES(?,?,?,?,?,?,1,1)');
  for (let i = 0; i < 450; i++) lead.run('lead-' + i, 'client-1', 'ref-' + i, 'hash', 'Synthetic ' + i, 'lead@example.test');
  sqlite.prepare("INSERT INTO rate_limits(key,hits,expires_at) VALUES('temporary',1,1)").run();

  globalThis.__exportHeaders = signedIn(sqlite, 'owner@example.test', 'google:owner');
  const response = await GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="orbitflow-\d{4}-\d\d-\d\d\.sql"$/);
  const sql = await response.text();
  assert.match(sql, /-- leads: 450 rows\n/);
  assert.match(sql, /-- complete\n$/);

  const copy = migrated();
  copy.exec('BEGIN;' + sql + 'COMMIT;');
  assert.deepEqual(tables(copy), tables(sqlite));
  for (const table of tables(sqlite)) {
    if (skipped.includes(table)) assert.equal(rows(copy, table).length, 0);
    else {
      assert.match(sql, new RegExp(`-- ${table}: \\d+ rows`));
      assert.deepEqual(rows(copy, table), rows(sqlite, table), table);
    }
  }
  assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(), []);
});
