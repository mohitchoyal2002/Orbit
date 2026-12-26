"use client";

import { useState, type FormEvent } from "react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import WorkspaceDialog from "@/components/workspace-dialog";
import { leadStatuses } from "@/lib/operations-shared";
import type { WorkspaceWhatsApp } from "@/lib/whatsapp";
import { accountProblems, dailyLimit, failureReason, offerResetDay, offerShortage, offersLeft, type AccountProblem, type WhatsAppCampaign } from "@/lib/whatsapp-shared";
import { MessagePreview } from "./preview";
import TemplateFields, { draftReady, draftText, emptyDraft, type Draft } from "./template-fields";
import type { Act } from "./workspace";

const numbers = new Intl.NumberFormat("en");
const dates = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const states: Record<WhatsAppCampaign["status"], { label: string; tone: string }> = {
  sending: { label: "Sending", tone: "contacted" }, paused: { label: "Paused", tone: "new" }, done: { label: "Finished", tone: "won" }, cancelled: { label: "Cancelled", tone: "lost" },
};
const people = (count: number) => `${numbers.format(count)} ${count === 1 ? "contact" : "contacts"}`;
const audienceName = (audience: string) => audience === "all" ? "Everyone who opted in" : `${audience[0].toUpperCase()}${audience.slice(1)} leads`;

export default function Campaigns({ data, business, act, reload }: { data: WorkspaceWhatsApp; business: string; act: Act; reload: () => Promise<void> }) {
  const [audience, setAudience] = useState("all"), [draft, setDraft] = useState<Draft>(emptyDraft);
  const [confirming, setConfirming] = useState(false), [requestId, setRequestId] = useState(""), [cancelling, setCancelling] = useState<WhatsAppCampaign | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [listError, setListError] = useState("");
  const templates = data.templates.filter(item => item.status === "APPROVED" && item.category === "MARKETING" && item.sendable);
  const template = templates.find(item => item.id === draft.template);
  const count = (status: string) => data.audience.statuses.find(item => item.status === status)?.contacts ?? 0;
  const recipients = audience === "all" ? data.audience.total : count(audience);
  const plusOne = audience === "all" ? data.audience.plusOne : data.audience.statuses.find(item => item.status === audience)?.plusOne ?? 0;
  const limit = dailyLimit(data.connection?.limit_tier ?? null);
  const left = offersLeft(data.offers), shortage = offerShortage(data.offers, recipients);
  const sending = data.campaigns.some(item => item.status === "sending");

  function review(event: FormEvent) {
    event.preventDefault();
    // Made when the summary opens: pressing Send twice still starts one campaign.
    setRequestId(crypto.randomUUID());
    setError("");
    setConfirming(true);
  }
  async function send() {
    setBusy(true);
    const result = await act({ action: "campaign", requestId, template: draft.template, audience, values: draft.values }, `Sending to ${people(recipients)}.`);
    setError(result.error ?? "");
    if (!result.error) { setConfirming(false); setDraft(emptyDraft); }
    await reload();
    setBusy(false);
  }
  async function change(id: string, next: "pause" | "resume" | "cancel", done: string) {
    setBusy(true);
    const result = await act({ action: "changeCampaign", id, change: next }, done);
    setListError(result.error ?? "");
    setCancelling(null);
    await reload();
    setBusy(false);
  }

  return <>
    <dl className="ws-stats wa-stats">
      <div><dt>Offers left this month</dt><dd>{numbers.format(left)}<small>of {numbers.format(data.offers.limit)}, resets {offerResetDay.format(data.offers.resetsAt)}</small></dd></div>
      <div><dt>Sent this month</dt><dd>{numbers.format(data.totals.month)}</dd></div>
      <div><dt>Agreed to offers</dt><dd>{numbers.format(data.audience.total)}</dd></div>
      <div><dt>Opted out</dt><dd>{numbers.format(data.audience.optedOut)}</dd></div>
    </dl>
    <div className="wa-layout">
      <form className="ws-panel wa-compose" onSubmit={review}>
        <h2>New campaign</h2>
        {!templates.length ? <><p className="wa-help">Campaigns use a marketing template that WhatsApp has approved. Create one first; the review can take up to 24 hours.</p>
          <a className="button button-primary" href="#templates">Create a template</a></> : <>
          <TemplateFields id="wa-campaign" templates={templates} draft={draft} onChange={setDraft}/>
          <div className="wa-field">
            <span id="wa-audience">Send to</span>
            <Select value={audience} onValueChange={setAudience}>
              <SelectTrigger aria-labelledby="wa-audience"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everyone who opted in ({numbers.format(data.audience.total)})</SelectItem>
                {leadStatuses.map(status => <SelectItem key={status} value={status} disabled={!count(status)}>{audienceName(status)} ({numbers.format(count(status))})</SelectItem>)}
              </SelectContent>
            </Select>
            {data.audience.updatesOnly > 0 && <small>{people(data.audience.updatesOnly)} agreed to updates but not offers, so {data.audience.updatesOnly === 1 ? "it is" : "they are"} left out.</small>}
          </div>
          {plusOne > 0 && <p className="wa-note">{people(plusOne)} {plusOne === 1 ? "has" : "have"} a +1 number. WhatsApp does not currently deliver offers to phones in the United States.</p>}
          {shortage && <p className="wa-note" id="wa-shortage">{shortage}</p>}
          {!shortage && limit !== null && recipients > limit && <p className="wa-note">WhatsApp lets your number start chats with {people(limit)} a day, so some of these may not go out. A smaller group is safer.</p>}
          <button className="button button-primary" aria-describedby={shortage ? "wa-shortage" : undefined} disabled={!recipients || !!shortage || sending || data.connection?.status !== "connected" || !draftReady(draft, template)}>{recipients ? `Review and send to ${people(recipients)}` : "No contacts to message"}</button>
          {sending && <p className="wa-help">You can start the next campaign when this one finishes.</p>}
          {!recipients && audience === "all" && <p className="wa-help">A lead counts here once it has a phone number and a recorded opt-in for offers.</p>}
        </>}
      </form>
      <section className="ws-panel wa-preview" aria-labelledby="wa-preview">
        <h2 id="wa-preview">Preview</h2>
        <MessagePreview business={business} header={template?.header} body={draftText(draft, template, "Olivia Smith")} footer={template?.footer} buttons={template?.buttons} empty="Choose a template to see the message."/>
        <small>“Olivia Smith” is a sample name. Each contact sees their own.</small>
      </section>
    </div>
    <section className="ws-panel wa-history" aria-labelledby="wa-history">
      <h2 id="wa-history">Your campaigns</h2>
      {listError && <p className="wa-note" role="alert">{listError}</p>}
      {data.campaigns.length ? <ul>{data.campaigns.map(item => {
        const finished = item.total - item.waiting;
        return <li key={item.id}>
          <div className="wa-campaign-head"><div><h3>{item.title}</h3><p>{audienceName(item.audience)} · <time dateTime={new Date(item.created_at).toISOString()}>{dates.format(item.created_at)}</time></p></div>
            <span className={`ws-status ws-status-${states[item.status].tone}`}>{states[item.status].label}</span></div>
          {(item.status === "sending" || item.status === "paused") && <div className="wa-progress"><progress max={item.total} value={finished} aria-label={`${item.title} progress`}/>
            <span>{numbers.format(finished)} of {numbers.format(item.total)}</span></div>}
          {item.status === "paused" && item.error_code && <p className="wa-note">{accountProblems[item.error_code as AccountProblem] ?? "Sending stopped."}</p>}
          <dl className="wa-results">
            <div><dt>Sent</dt><dd>{numbers.format(item.sent)}</dd></div><div><dt>Delivered</dt><dd>{numbers.format(item.delivered)}</dd></div>
            <div><dt>Read</dt><dd>{numbers.format(item.read)}</dd></div><div><dt>Not sent</dt><dd>{numbers.format(item.failed)}</dd></div>
            {item.review > 0 && <div><dt>Not confirmed</dt><dd>{numbers.format(item.review)}</dd></div>}
          </dl>
          {item.reasons.length > 0 && <details className="wa-reasons"><summary>Why {item.failed === 1 ? "one message wasn’t" : "some weren’t"} sent</summary>
            <ul>{item.reasons.map(reason => <li key={reason.code}><strong>{numbers.format(reason.count)}</strong>{failureReason(reason.code)}</li>)}</ul></details>}
          {(item.status === "sending" || item.status === "paused") && <div className="wa-campaign-actions">
            {item.status === "sending" ? <button type="button" className="ws-open" disabled={busy} onClick={() => void change(item.id, "pause", "Campaign paused.")}>Pause</button>
              : <button type="button" className="ws-open" disabled={busy} onClick={() => void change(item.id, "resume", "Campaign resumed.")}>Resume</button>}
            <button type="button" className="ws-open" disabled={busy} onClick={() => setCancelling(item)}>Cancel the rest</button></div>}
        </li>;
      })}</ul> : <p className="wa-help">No campaigns yet.</p>}
    </section>
    <WorkspaceDialog open={confirming} onOpenChange={value => { if (!busy) setConfirming(value); }} className="op-dialog wa-confirm">
      <DialogHeader><DialogTitle>Send to {people(recipients)}?</DialogTitle><DialogDescription>Messages start going out right away and can’t be taken back.</DialogDescription></DialogHeader>
      <dl className="wa-summary"><div><dt>Template</dt><dd>{template?.title}</dd></div><div><dt>Send to</dt><dd>{audienceName(audience)}</dd></div><div><dt>Offers</dt><dd>Uses {numbers.format(recipients)}. You’ll have {numbers.format(Math.max(0, left - recipients))} left this month.</dd></div><div><dt>Cost</dt><dd>Meta charges your account for each marketing message.</dd></div></dl>
      <p className="wa-help">Only continue if these contacts agreed to get offers from {business} on WhatsApp.</p>
      {error && <p className="op-error" role="alert">{error}</p>}
      <div className="wa-dialog-actions"><button type="button" className="button button-outline" disabled={busy} onClick={() => setConfirming(false)}>Go back</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void send()}>{busy ? "Starting…" : "Send now"}</button></div>
    </WorkspaceDialog>
    <WorkspaceDialog open={!!cancelling} onOpenChange={value => { if (!value && !busy) setCancelling(null); }} className="op-dialog wa-confirm">
      <DialogHeader><DialogTitle>Cancel the rest of this campaign?</DialogTitle><DialogDescription>{cancelling && `${people(cancelling.waiting)} won’t get “${cancelling.title}”. Messages already sent stay sent.`}</DialogDescription></DialogHeader>
      <div className="wa-dialog-actions"><button type="button" className="button button-outline" disabled={busy} onClick={() => setCancelling(null)}>Keep it</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => cancelling && void change(cancelling.id, "cancel", "Campaign cancelled.")}>Cancel the rest</button></div>
    </WorkspaceDialog>
  </>;
}
