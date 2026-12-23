"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Mail, RefreshCw } from "lucide-react";
import type { SupportRequest } from "@/lib/support";

type SupportDirectory = { requests: SupportRequest[]; open: number; hasMore: boolean; error?: string };
type Action = "resolve" | "reopen" | "retryEmail";

const dates = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const emailLabels: Record<SupportRequest["email_status"], string> = {
  pending: "Email pending",
  sending: "Sending email",
  sent: "Email accepted",
  failed: "Email failed",
  unconfigured: "Email setup required",
  needs_review: "Email needs review",
};

export default function HelpAndSupport() {
  const [data, setData] = useState<SupportDirectory>();
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/support?page=${page}`, { signal, cache: "no-store" });
      const result = await response.json() as SupportDirectory;
      if (!response.ok) throw new Error(result.error || "Support requests could not be loaded.");
      if (!signal?.aborted) { setData(result); setError(""); }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : "Support requests could not be loaded.");
    }
  }, [page]);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { if (!document.hidden) void load(controller.signal); };
    const first = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 15000);
    return () => { controller.abort(); window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  async function update(id: string, action: Action) {
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/support", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error || "The request could not be updated.");
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The request could not be updated.");
    } finally {
      setBusy("");
    }
  }

  function changePage(next: number) {
    setData(undefined);
    setPage(next);
  }

  return <>
    <header className="admin-heading"><div><h1>Help &amp; Support</h1><p>Workspace onboarding and access requests from signed-in users.</p></div>
      <button type="button" className="admin-icon" aria-label="Refresh support requests" onClick={() => void load()}><RefreshCw size={17}/></button>
    </header>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <section className="admin-card admin-support" aria-labelledby="support-requests">
      <div className="admin-card-head"><div><h2 id="support-requests">Support requests</h2><p>{data ? `${data.open} open` : "Loading requests…"}</p></div></div>
      {data && !data.requests.length && <p className="admin-empty">No support requests yet.</p>}
      {data?.requests.map(item => <article className="admin-support-request" key={item.id}>
        <div className="admin-support-row">
          <div><strong>{item.email}</strong> <time dateTime={new Date(item.created_at).toISOString()}>{dates.format(item.created_at)} IST</time></div>
          <div className="admin-support-badges"><span className={item.resolved_at ? undefined : "admin-support-open"}>{item.resolved_at ? "Resolved" : "Open"}</span><span>{emailLabels[item.email_status]}</span></div>
        </div>
        <p>{item.message}</p>
        <div className="admin-support-actions">
          <a href={`mailto:${encodeURIComponent(item.email)}?subject=OrbitFlow%20workspace%20support`}><Mail size={16}/>Reply by email</a>
          <button type="button" disabled={!!busy} onClick={() => void update(item.id, item.resolved_at ? "reopen" : "resolve")}>{item.resolved_at ? "Reopen" : "Mark resolved"}</button>
          {item.email_status !== "sent" && item.email_status !== "needs_review" && <button type="button" disabled={!!busy}
            onClick={() => void update(item.id, "retryEmail")}>{busy === item.id ? "Working…" : "Retry notification"}</button>}
        </div>
      </article>)}
      {(page > 0 || data?.hasMore) && <div className="admin-support-pagination">
        <button type="button" className="admin-icon" disabled={!page || !!busy} aria-label="Previous requests" onClick={() => changePage(page - 1)}><ArrowLeft size={16}/></button>
        <span>Page {page + 1}</span>
        <button type="button" className="admin-icon" disabled={!data?.hasMore || !!busy} aria-label="Next requests" onClick={() => changePage(page + 1)}><ArrowRight size={16}/></button>
      </div>}
    </section>
  </>;
}
