import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

const migrations = new URL("../drizzle/", import.meta.url);
const { entries } = JSON.parse(readFileSync(new URL("meta/_journal.json", migrations), "utf8"));
const published = "0008_flippant_mindworm";

test("upgrades the v30 database and keeps its workspace roles, calls and metrics", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    const previous = entries.findIndex(entry => entry.tag === published);
    assert.equal(previous, 8);
    const apply = ({ tag }) => db.exec(readFileSync(new URL(tag + ".sql", migrations), "utf8"));
    entries.slice(0, previous + 1).forEach(apply);

    db.exec(`
      INSERT INTO clients (id, name, intake_key_hash, created_at) VALUES ('pride', 'Existing workspace', 'fixture', 1);
      INSERT INTO memberships (id, client_id, email, role, created_at) VALUES ('member', 'pride', 'viewer@example.test', 'viewer', 1);
      INSERT INTO leads (id, client_id, external_ref, payload_hash, name, email, created_at, updated_at)
        VALUES ('lead', 'pride', 'fixture', 'fixture', 'Fixture', 'lead@example.test', 1, 1);
      INSERT INTO voice_settings (client_id, admin_enabled, client_enabled, updated_at, updated_by)
        VALUES ('pride', 1, 0, 1, 'fixture');
      INSERT INTO voice_campaigns (id, client_id, name, status, content_hash, created_by, created_at, updated_at)
        VALUES ('campaign', 'pride', 'Existing campaign', 'paused', 'fixture', 'fixture', 1, 1);
      INSERT INTO voice_calls (id, client_id, lead_id, phone, campaign_id, status, next_at, expires_at, created_at, updated_at)
        VALUES ('call', 'pride', 'lead', '+447700900001', 'campaign', 'completed', 1, 2, 1, 1);
      INSERT INTO anonymous_metrics (client_id, day, event, count) VALUES ('pride', '2026-10-01', 'page_view', 25);
    `);

    for (const entry of entries.slice(previous + 1)) {
      assert.ok(entry.when > entries[previous].when);
      apply(entry);
    }

    const field = (sql, column) => db.prepare(sql).get()[column];
    assert.equal(field("SELECT role FROM memberships WHERE id='member'", "role"), "viewer");
    assert.equal(field("SELECT campaign_id FROM voice_calls WHERE id='call'", "campaign_id"), "campaign");
    assert.equal(field("SELECT status FROM voice_campaigns WHERE id='campaign'", "status"), "paused");
    assert.equal(field("SELECT count FROM anonymous_metrics WHERE client_id='pride'", "count"), 25);
    assert.equal(field("SELECT admin_enabled FROM voice_settings WHERE client_id='pride'", "admin_enabled"), 1);
    assert.equal(field("SELECT client_enabled FROM voice_settings WHERE client_id='pride'", "client_enabled"), 0);
    assert.equal(field("SELECT tracking_enabled FROM clients WHERE id='pride'", "tracking_enabled"), 1);
    assert.equal(field("SELECT whatsapp_enabled FROM clients WHERE id='pride'", "whatsapp_enabled"), 0);
    assert.equal(field("SELECT archived_at FROM clients WHERE id='pride'", "archived_at"), null);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
