"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Inbox as InboxIcon, Mail, RefreshCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";

const statuses = ["new", "contacted", "closed"] as const;
type Status = typeof statuses[number];
type Filter = "all" | Status;
type Enquiry = {
  id: string; reference: string; name: string; email: string; company: string;
  goal: string; plan: string; message: string; status: Status; created_at: number;
};
type Listing = { items: Enquiry[]; counts: { status: Status; count: number }[]; next: string | null; error?: string };

const labels: Record<Filter, string> = { all: "All enquiries", new: "New", contacted: "Contacted", closed: "Closed" };
const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const number = new Intl.NumberFormat("en-IN");

function EnquiryStatus({ status }: { status: Status }) {
  return <span className={cn("admin-enquiry-status", `admin-enquiry-status-${status}`)}>{labels[status]}</span>;
}

export default function Inbox({ websiteHref, onNotice }: { websiteHref: string; onNotice: (notice: string) => void }) {
  const [listing, setListing] = useState<Listing>();
  const [filter, setFilter] = useState<Filter>("all");
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Enquiry>();
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const loadSequence = useRef(0);
  const before = cursors.at(-1) ?? "";

  const load = useCallback(async (signal?: AbortSignal, quiet = false) => {
    const sequence = ++loadSequence.current;
    if (!quiet) setLoading(true);
    try {
      const params = new URLSearchParams({ status: filter });
      if (before) params.set("before", before);
      const res = await fetch(`/api/studio/enquiries?${params}`, { cache: "no-store", signal });
      const data = await res.json() as Listing;
      if (!res.ok) throw new Error(data.error || "Unable to load enquiries.");
      if (sequence === loadSequence.current && !signal?.aborted) {
        setListing(data);
        setError("");
      }
    } catch (err) {
      if (sequence === loadSequence.current && !signal?.aborted) {
        setError(err instanceof Error ? err.message : "Unable to load enquiries.");
      }
    } finally {
      if (sequence === loadSequence.current && !signal?.aborted) setLoading(false);
    }
  }, [filter, before]);

  useEffect(() => {
    const controller = new AbortController();
    const first = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(first); controller.abort(); };
  }, [load]);

  useEffect(() => {
    if (before || selected || busy || loading) return;
    const controller = new AbortController();
    const refresh = () => { if (!document.hidden) void load(controller.signal, true); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); controller.abort(); };
  }, [before, selected, busy, loading, load]);

  function changeFilter(value: Filter) {
    if (filter === value && !cursors.length) return;
    setLoading(true);
    setFilter(value);
    setCursors([]);
  }

  async function update(status?: Status) {
    if (!selected || busy) return;
    setBusy(true);
    setActionError("");
    try {
      const res = await fetch("/api/studio/enquiries", {
        method: status ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selected.id, ...(status ? { status } : {}) }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) throw new Error(data.error || "The enquiry could not be updated.");
      onNotice(status ? `Enquiry marked ${status}.` : "Enquiry deleted.");
      setDeleting(false);
      setSelected(undefined);
      if (status && (filter === "all" || status === filter)) await load(undefined, true);
      else if (listing?.items.length === 1 && cursors.length) setCursors(old => old.slice(0, -1));
      else await load(undefined, true);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "The enquiry could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  const total = listing?.counts.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const items = listing?.items ?? [];
  const filters: Filter[] = ["all", ...statuses];

  return <section className="admin-inbox" aria-labelledby="admin-inbox-heading">
    <header className="admin-heading">
      <div>
        <h1 id="admin-inbox-heading" ref={heading} tabIndex={-1}>Enquiry inbox</h1>
        <p>Submissions from the OrbitFlow website enquiry form.</p>
      </div>
      <button type="button" className="admin-secondary" onClick={() => void load()} disabled={loading}>
        <RefreshCw size={16} aria-hidden="true"/>Refresh
      </button>
    </header>
    <div className="admin-inbox-filters" role="group" aria-label="Filter enquiries by status">
      {filters.map(status => <button key={status} type="button" aria-pressed={filter === status}
        onClick={() => changeFilter(status)}>
        <span>{labels[status]}</span>
        <strong>{listing ? number.format(status === "all" ? total : listing.counts.find(row => row.status === status)?.count ?? 0) : "—"}</strong>
      </button>)}
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    <section className="admin-card admin-enquiry-list" aria-labelledby="admin-enquiry-heading" aria-busy={loading}>
      <div className="admin-card-head">
        <div><h2 id="admin-enquiry-heading">Website enquiries</h2>
          <p>{loading ? "Loading enquiries…" : `${labels[filter]} · ${items.length} on this page`}</p></div>
      </div>
      {loading ? <div className="admin-inbox-skeleton" aria-hidden="true"><span/><span/><span/></div> :
        !items.length && !error ? <div className="admin-inbox-empty">
          <span className="admin-inbox-empty-icon"><InboxIcon size={22} aria-hidden="true"/></span>
          <h3>{filter === "all" ? "No enquiries yet" : `No ${filter} enquiries`}</h3>
          <p>{filter === "all" ? "New website form submissions will appear here." : "Choose a different status to see more enquiries."}</p>
          {filter === "all"
            ? <a className="admin-secondary" href={websiteHref}>Open website <ArrowUpRight size={15} aria-hidden="true"/></a>
            : <button type="button" className="admin-secondary" onClick={() => changeFilter("all")}>View all enquiries</button>}
        </div> : items.length > 0 ? <>
          <div className="admin-inbox-columns" aria-hidden="true">
            <span>Company &amp; contact</span><span>Interest</span><span>Status</span><span>Received</span><span/>
          </div>
          <ul className="admin-enquiry-rows">
            {items.map(item => <li key={item.id}>
              <div className="admin-enquiry-contact"><strong>{item.company}</strong><span>{item.name} · {item.email}</span></div>
              <div className="admin-enquiry-interest"><strong>{item.goal}</strong><span>{item.plan}</span></div>
              <EnquiryStatus status={item.status}/>
              <time dateTime={new Date(item.created_at).toISOString()}>{date.format(item.created_at)}</time>
              <button type="button" className="admin-secondary admin-enquiry-open" aria-label={`View brief for ${item.company}`}
                onClick={event => { trigger.current = event.currentTarget; setSelected(item); setActionError(""); }}>
                View brief
              </button>
            </li>)}
          </ul>
        </> : null}
      {(cursors.length > 0 || !!listing?.next) && <nav className="admin-enquiry-pagination" aria-label="Enquiry pages">
        <button type="button" className="admin-secondary" disabled={!cursors.length || loading}
          onClick={() => { setLoading(true); setCursors(old => old.slice(0, -1)); }}><ArrowLeft size={16} aria-hidden="true"/>Newer</button>
        <span>Page {cursors.length + 1}</span>
        <button type="button" className="admin-secondary" disabled={!listing?.next || loading}
          onClick={() => { if (listing?.next) { setLoading(true); setCursors(old => [...old, listing.next!]); } }}>
          Older <ArrowRight size={16} aria-hidden="true"/>
        </button>
      </nav>}
    </section>
    <WorkspaceDialog open={!!selected} onOpenChange={open => { if (!open && !busy) setSelected(undefined); }} className="admin-dialog admin-brief"
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (trigger.current?.isConnected) trigger.current.focus();
          else heading.current?.focus();
        }}>
        {selected && <>
          <DialogHeader>
            <span className="admin-brief-reference">{selected.reference}</span>
            <DialogTitle>{selected.company}</DialogTitle>
            <DialogDescription>{selected.name} · {selected.email}</DialogDescription>
          </DialogHeader>
          <dl className="admin-brief-meta">
            <div><dt>Interest</dt><dd>{selected.goal}</dd></div>
            <div><dt>Plan</dt><dd>{selected.plan}</dd></div>
            <div><dt>Status</dt><dd><EnquiryStatus status={selected.status}/></dd></div>
          </dl>
          <p className="admin-brief-text">{selected.message}</p>
          {actionError && !deleting && <p className="admin-error" role="alert">{actionError}</p>}
          <div className="admin-brief-actions">
            <a className="admin-primary" href={`mailto:${encodeURIComponent(selected.email)}?subject=${encodeURIComponent("OrbitFlow enquiry " + selected.reference)}`}><Mail size={16} aria-hidden="true"/>Reply by email</a>
            {selected.status === "new" ? <button type="button" className="admin-secondary" disabled={busy} onClick={() => void update("contacted")}><Check size={16} aria-hidden="true"/>Mark contacted</button>
              : <button type="button" className="admin-secondary" disabled={busy} onClick={() => void update("new")}>Mark as new</button>}
            {selected.status !== "closed" && <button type="button" className="admin-secondary" disabled={busy} onClick={() => void update("closed")}>Close enquiry</button>}
            <button type="button" className="admin-icon admin-delete" disabled={busy} onClick={() => { setActionError(""); setDeleting(true); }} aria-label="Delete enquiry"><Trash2 size={17} aria-hidden="true"/></button>
          </div>
          <AlertDialog open={deleting} onOpenChange={open => { if (!busy) setDeleting(open); }}>
            <AlertDialogContent className="admin-dialog">
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this enquiry?</AlertDialogTitle>
                <AlertDialogDescription>This permanently removes {selected.reference} and its contact details.</AlertDialogDescription>
              </AlertDialogHeader>
              {actionError && <p className="admin-error" role="alert">{actionError}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel className="admin-secondary" disabled={busy}>Keep enquiry</AlertDialogCancel>
                <AlertDialogAction className="admin-danger" disabled={busy} onClick={event => { event.preventDefault(); void update(); }}>
                  {busy ? "Deleting…" : "Delete enquiry"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>}
      </WorkspaceDialog>
  </section>;
}
