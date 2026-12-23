"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarDays, IndianRupee, MessageCircle, Pencil, RefreshCw } from "lucide-react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import { SITE_ORIGINS } from "@/lib/site-domains";
import { OFFERS_PER_MONTH, rupees } from "@/lib/subscription";
import type { WhatsAppOverview } from "@/lib/whatsapp";
import { formatPhone, INDIA_RATES } from "@/lib/whatsapp-shared";

const numbers = new Intl.NumberFormat("en-IN");
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dates = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const connections = { connected: "Connected", needs_pin: "Not finished", attention: "Needs attention", disconnected: "Disconnected" };

export default function WhatsAppActivity({ onNotice }: { onNotice: (message: string) => void }) {
  const [data, setData] = useState<WhatsAppOverview>();
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<WhatsAppOverview["workspaces"][number]>();

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/whatsapp", { signal, cache: "no-store" });
      const result = await response.json() as WhatsAppOverview & { error?: string };
      if (!response.ok) throw new Error(result.error || "WhatsApp messages could not be loaded.");
      if (!signal?.aborted) { setData(result); setError(""); }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : "WhatsApp messages could not be loaded.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { if (!document.hidden) void load(controller.signal); };
    const first = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 15000);
    return () => { controller.abort(); window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  const total = (value?: number) => value === undefined ? "—" : numbers.format(value);

  return <>
    <header className="admin-heading"><div><h1>WhatsApp</h1><p>Messages sent from all client workspaces.</p></div>
      <div className="admin-scope"><button type="button" className="admin-icon" aria-label="Refresh WhatsApp messages" title="Refresh" onClick={() => void load()}><RefreshCw size={17}/></button></div>
    </header>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <section className="admin-stats" aria-label="WhatsApp totals">
      <div><span>Total sent <MessageCircle size={19}/></span><strong>{total(data?.totals.sent)}</strong><small>Accepted by WhatsApp</small></div>
      <div><span>Sent this month <CalendarDays size={19}/></span><strong>{total(data?.totals.month)}</strong><small>India time</small></div>
      <div><span>Meta charges this month <IndianRupee size={19}/></span><strong>{data ? money.format(data.totals.cost) : "—"}</strong><small>Estimate before GST</small></div>
      <div><span>Need attention <AlertTriangle size={19}/></span><strong>{total(data?.totals.attention)}</strong><small>Not sent, or not confirmed</small></div>
    </section>
    {data && !data.setup.ready && <section className="admin-card admin-meta" aria-labelledby="meta-setup">
      <h2 id="meta-setup">Clients can’t connect a number yet</h2>
      <p>OrbitFlow needs its own Meta app first. Add these settings on the server, then use the webhook address below in the app. The steps are in <code>docs/whatsapp.md</code>.</p>
      <dl><div><dt>Missing settings</dt><dd>{data.setup.missing.map(name => <code key={name}>{name}</code>)}</dd></div>
        <div><dt>Webhook address</dt><dd><code>{SITE_ORIGINS.client}/api/whatsapp/webhook</code></dd></div></dl>
    </section>}
    <section className="admin-card admin-directory admin-whatsapp" aria-labelledby="whatsapp-workspaces">
      <div className="admin-card-head"><div><h2 id="whatsapp-workspaces">Messages by workspace</h2><p>Clients pay Meta directly. The charges here are for connected numbers only, and demo messages are not counted.</p></div></div>
      {!data?.workspaces.length ? <p className="admin-empty">{data ? "Create a workspace to get started." : error ? "Nothing to show." : "Loading messages…"}</p> : <div className="admin-table-wrap">
        <table><thead><tr><th scope="col">Workspace</th><th scope="col">Number</th><th scope="col">Total sent</th><th scope="col">This month</th><th scope="col">Offers this month</th><th scope="col">Meta charges</th><th scope="col">Waiting</th><th scope="col">Need attention</th></tr></thead>
          <tbody>{data.workspaces.map(workspace => <tr key={workspace.id}>
            <td><strong>{workspace.name}</strong>{!workspace.active && <small>Archived</small>}</td>
            <td data-label="Number">{workspace.connection ? <>{workspace.number && formatPhone(workspace.number)}<small>{connections[workspace.connection]}</small></> : "Not connected"}</td>
            <td data-label="Total sent">{numbers.format(workspace.sent)}<small>{workspace.last_sent ? `Last ${dates.format(workspace.last_sent)}` : "None yet"}</small></td>
            <td data-label="This month">{numbers.format(workspace.month)}</td>
            <td data-label="Offers this month"><div className="admin-offers"><span>{numbers.format(workspace.offers)} of {numbers.format(workspace.offer_limit)}</span>
              {!!workspace.active && <button type="button" className="admin-icon" aria-label={`Change the offer limit for ${workspace.name}`} title="Change limit" onClick={() => setEditing(workspace)}><Pencil size={15}/></button>}</div></td>
            <td data-label="Meta charges">{money.format(workspace.cost)}{workspace.unpriced > 0 && <small>+ {numbers.format(workspace.unpriced)} outside India</small>}</td>
            <td data-label="Waiting">{numbers.format(workspace.waiting)}</td>
            <td data-label="Need attention">{numbers.format(workspace.attention)}</td>
          </tr>)}</tbody></table>
      </div>}
    </section>
    <WorkspaceDialog open={!!editing} onOpenChange={value => { if (!value) setEditing(undefined); }} className="admin-dialog">
      {editing && <OfferLimit workspace={editing} onSaved={() => { setEditing(undefined); onNotice("Offer limit saved."); void load(); }}/>}
    </WorkspaceDialog>
  </>;
}

function OfferLimit({ workspace, onSaved }: { workspace: WhatsAppOverview["workspaces"][number]; onSaved: () => void }) {
  const [limit, setLimit] = useState(String(workspace.offer_limit)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "offerLimit", client: workspace.id, limit: Number(limit) }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "The limit could not be saved.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The limit could not be saved.");
      setBusy(false);
    }
  }
  return <>
    <DialogHeader><DialogTitle>Monthly offers for {workspace.name}</DialogTitle><DialogDescription>Basic includes {numbers.format(OFFERS_PER_MONTH)} offers a month. Chat replies are not limited.</DialogDescription></DialogHeader>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <form className="admin-form" onSubmit={save}>
      <label>Offers a month<input type="number" inputMode="numeric" required min={1} max={100000} step={1} value={limit} aria-describedby="offer-cost" onChange={event => setLimit(event.target.value)}/></label>
      <p id="offer-cost" className="admin-hint">{Number(limit) > 0 ? `Sending all of them in India costs about ${rupees.format(Number(limit) * INDIA_RATES.marketing)} before GST.` : "Enter 1 or more."}</p>
      <button type="submit" className="admin-primary" disabled={busy}>{busy ? "Saving…" : "Save limit"}</button>
    </form>
  </>;
}
