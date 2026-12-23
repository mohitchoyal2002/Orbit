"use client";

import { useState } from "react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import type { WorkspaceWhatsApp } from "@/lib/whatsapp";
import { dailyLimit, formatPhone, type WhatsAppConnection } from "@/lib/whatsapp-shared";
import { useFacebookSignup } from "./connect";
import { Problem, type Act } from "./workspace";

const numbers = new Intl.NumberFormat("en-IN");
const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
const quality: Record<string, string> = { GREEN: "Good", YELLOW: "Fair. Some people blocked or reported your messages.", RED: "Low. Many people blocked or reported your messages." };
const states = { connected: { label: "Connected", tone: "won" }, needs_pin: { label: "Not finished", tone: "new" }, attention: { label: "Needs attention", tone: "new" }, disconnected: { label: "Disconnected", tone: "lost" } };

export default function NumberSettings({ connection, setup, act, reload }: { connection: WhatsAppConnection; setup: WorkspaceWhatsApp["setup"]; act: Act; reload: () => Promise<void> }) {
  const signup = useFacebookSignup(setup, act, reload);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [leaving, setLeaving] = useState(false);
  const limit = dailyLimit(connection.limit_tier);

  async function run(payload: Record<string, unknown>, done: string) {
    setBusy(true);
    const result = await act(payload, done);
    setError(result.error ?? "");
    setLeaving(false);
    await reload();
    setBusy(false);
  }
  return <>
    {connection.status === "attention" && <Problem code={connection.error_code}/>}
    <section className="ws-panel wa-settings" aria-labelledby="wa-settings">
      <div className="wa-section-head"><div><h2 id="wa-settings">{formatPhone(connection.display_phone) || "Your number"}</h2><p>{connection.verified_name}</p></div>
        <span className={`ws-status ws-status-${states[connection.status].tone}`}>{states[connection.status].label}</span></div>
      <dl>
        <div><dt>Connected on</dt><dd>{day.format(connection.connected_at)}</dd></div>
        {connection.token_expires_at && <div><dt>Connect again by</dt><dd>{day.format(connection.token_expires_at)}. Sending stops after this date.</dd></div>}
        <div><dt>Message quality</dt><dd>{quality[connection.quality ?? ""] ?? "Not rated yet"}</dd></div>
        <div><dt>New chats per day</dt><dd>{limit ? `Up to ${numbers.format(limit)}. WhatsApp raises this as you send good messages.` : /UNLIMITED/.test(connection.limit_tier ?? "") ? "No limit" : "WhatsApp hasn’t shared a limit"}</dd></div>
        <div><dt>WhatsApp Business app</dt><dd>{connection.on_app ? "Also works on your phone. Messages you send there show here too." : "Not used with this number"}</dd></div>
        <div><dt>Message charges</dt><dd>Meta bills you directly. <a href="https://business.facebook.com/wa/manage/home/" target="_blank" rel="noreferrer">Add a payment method in WhatsApp Manager</a></dd></div>
      </dl>
      <div className="wa-settings-actions">
        <button type="button" className="button button-outline" disabled={busy} onClick={() => void run({ action: "refresh" }, "Number checked.")}>{busy ? "Checking…" : "Check again"}</button>
        <button type="button" className="button button-outline" disabled={busy || !signup.ready || signup.busy} onClick={signup.connect}>{signup.busy ? "Connecting…" : "Connect again"}</button>
        <button type="button" className="button button-outline" disabled={busy} onClick={() => setLeaving(true)}>Disconnect</button>
      </div>
      <p className="wa-note" role="alert">{error || signup.error}</p>
    </section>
    <WorkspaceDialog open={leaving} onOpenChange={value => { if (!busy) setLeaving(value); }} className="op-dialog wa-confirm">
      <DialogHeader><DialogTitle>Disconnect this number?</DialogTitle><DialogDescription>New messages stop arriving here and unfinished campaigns are cancelled. Your past chats stay saved.</DialogDescription></DialogHeader>
      <div className="wa-dialog-actions"><button type="button" className="button button-outline" disabled={busy} onClick={() => setLeaving(false)}>Keep it connected</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void run({ action: "disconnect" }, "Number disconnected.")}>{busy ? "Disconnecting…" : "Disconnect"}</button></div>
    </WorkspaceDialog>
  </>;
}
