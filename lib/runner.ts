import { database } from "@/db/connection";
import { processIncoming } from "./coaching";
import { processOutgoing } from "./coaching-whatsapp";
import { purgeExpiredAuth } from "./google-auth";
import { processVoiceCalls, purgeVoiceTranscripts } from "./voice";
import { processWhatsApp } from "./whatsapp-messages";
import { purgeExpiredWidgetData } from "./widget";
import { processJobs, recurringReports } from "./workflow-engine";

export async function runCallQueue() {
  await database().prepare("INSERT INTO rate_limits(key,hits,expires_at) VALUES('voice-runner-heartbeat',1,?) ON CONFLICT(key) DO UPDATE SET expires_at=excluded.expires_at")
    .bind(Date.now() + 15 * 60000).run();
  const calls = await processVoiceCalls();
  await purgeVoiceTranscripts();
  return calls;
}

/** Work that was due over a day ago must not go out by surprise when the runner starts again. The owner can retry it. */
async function holdOverdue() {
  const db = database(), now = Date.now(), limit = now - 24 * 3600000;
  await db.batch([
    db.prepare("UPDATE workflow_jobs SET status='blocked',error_code='waited_too_long',updated_at=? WHERE status IN ('pending','retry') AND next_at<?").bind(now, limit),
    db.prepare("UPDATE coaching_messages SET status='blocked',error_code='waited_too_long',updated_at=? WHERE direction='outbound' AND status IN ('queued','retry') AND send_at<?").bind(now, limit),
  ]);
}

/** Runs every background task. One failing task does not stop the others. */
export async function runAll() {
  await holdOverdue();
  const tasks = {
    calls: runCallQueue,
    jobs: () => processJobs(),
    reports: recurringReports,
    incoming: () => processIncoming(),
    outgoing: () => processOutgoing(),
    whatsapp: () => processWhatsApp(),
    widgetCleanup: () => purgeExpiredWidgetData(),
    sessionCleanup: purgeExpiredAuth,
    limitCleanup: () => database().prepare("DELETE FROM rate_limits WHERE expires_at < ?").bind(Date.now()).run().then(() => undefined),
  };
  const results: Record<string, unknown> = {}, failed: string[] = [];
  for (const [name, task] of Object.entries(tasks)) {
    try { results[name] = await task(); } catch { failed.push(name); }
  }
  if (failed.length) console.error("Scheduled tasks failed:", failed.join(", "));
  return { ...results, failed };
}
