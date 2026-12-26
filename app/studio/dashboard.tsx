"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, Building2, CircleHelp, CreditCard, Globe, Inbox as InboxIcon, IndianRupee, LayoutDashboard, LogOut, MessageCircle, Pencil, Plus, Radio, RefreshCw, RotateCcw, Trash2, UserX } from "lucide-react";
import { OrbitMark } from "@/components/orbit-brand";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import type { BrandLogo } from "@/lib/brand";
import { money, rupees } from "@/lib/subscription";
import type { DashboardData, Workspace } from "@/lib/workspaces";
import type { SiteNavigation } from "@/lib/site-domains";
import Inbox from "./inbox";
import LogoField from "./logo-field";
import HelpAndSupport from "./support";
import WhatsAppActivity from "./whatsapp";
import NoticeToast from "@/components/notice-toast";

const numbers = new Intl.NumberFormat("en-IN");
const amounts = new Intl.ListFormat("en-GB");
const dates = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const weekdays = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short" });
const labels: Record<string, string> = {
  workspace_created: "Workspace created",
  workspace_renamed: "Workspace renamed",
  logo_updated: "Workspace logo changed",
  logo_removed: "Workspace logo removed",
  workspace_archived: "Workspace archived",
  workspace_restored: "Workspace restored",
  tracking_enabled: "AI tracking enabled",
  tracking_disabled: "AI tracking disabled",
  whatsapp_enabled: "WhatsApp marketing enabled",
  whatsapp_disabled: "WhatsApp marketing disabled",
  whatsapp_offers_changed: "WhatsApp offer limit changed",
  subscription_started: "Subscription started",
  subscription_cancelled: "Subscription cancelled",
  subscription_failed: "Subscription stopped after failed payments",
  subscription_lock_on: "Subscription lock turned on",
  subscription_lock_off: "Subscription lock turned off",
  calling_enabled: "AI calling enabled",
  calling_disabled: "AI calling disabled",
  lead_received: "Lead captured",
  enquiry_received: "Website enquiry received",
  call_attempt: "AI call attempted",
};

const features = { tracking: "AI tracking", whatsapp: "WhatsApp marketing", calling: "AI calling" };

const sections = [
  { id: "dashboard", name: "Dashboard", icon: LayoutDashboard },
  { id: "inbox", name: "Inbox", icon: InboxIcon },
  { id: "whatsapp", name: "WhatsApp", icon: MessageCircle },
  { id: "support", name: "Help & Support", icon: CircleHelp },
] as const;

function watchHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

type Modal = { type: "create"; id: string } | { type: "rename" | "archive"; workspace: Workspace } | { type: "key"; id: string; key: string };
type MutationResult = { error?: string; clientId?: string; intakeKey?: string };

export default function AdminDashboard({ navigation, clientHref }: { navigation: SiteNavigation; clientHref: string }) {
  const [data, setData] = useState<DashboardData>();
  const hash = useSyncExternalStore(watchHash, () => window.location.hash.slice(1), () => "");
  const section = sections.find(item => item.id === hash)?.id ?? "dashboard";
  const [selected, setSelected] = useState("");
  const [modal, setModal] = useState<Modal>();
  const [logo, setLogo] = useState<BrandLogo | null>();
  const [choosingTheme, setChoosingTheme] = useState(false);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const loadNumber = useRef(0);
  const saves = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++loadNumber.current;
    try {
      const response = await fetch(`/api/admin${selected ? `?client=${encodeURIComponent(selected)}` : ""}`, { cache: "no-store", signal });
      const payload = await response.json() as DashboardData & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Unable to load the dashboard.");
      if (sequence !== loadNumber.current || signal?.aborted) return;
      if (selected && !payload.workspaces.some((workspace: Workspace) => workspace.id === selected)) {
        setSelected("");
        return;
      }
      setData(payload);
      setError("");
    } catch (e) {
      if (sequence === loadNumber.current && !signal?.aborted) setError(e instanceof Error ? e.message : "Unable to load the dashboard.");
    }
  }, [selected]);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      if (!document.hidden && !pendingSaves.current) void load(controller.signal);
    };
    const first = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const current = data?.workspaces.find(workspace => workspace.id === selected);
  const displayed = data?.workspaces.filter(workspace => workspace.name.toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
  const maxViews = Math.max(1, ...(data?.traffic.map(day => day.views) ?? []));
  const clients = data?.workspaces.filter(workspace => !workspace.demo).length ?? 0;
  const { subscribed, revenue, abroad } = data?.subscriptions ?? { subscribed: 0, revenue: 0, abroad: [] };
  const noticeShown = useCallback(() => setNotice(""), []);

  function open(next: Modal) {
    setMutationError("");
    setLogo(undefined);
    setChoosingTheme(false);
    setModal(next);
  }

  async function mutate(payload: object, message: string) {
    setBusy(true);
    setMutationError("");
    try {
      const res = await fetch("/api/admin", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result = await res.json() as MutationResult;
      if (!res.ok) throw new Error(result.error || "The change could not be saved.");
      setNotice(message);
      return result;
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "The change could not be saved.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || modal.type === "key") return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name"));
    if (modal.type === "create") {
      const result = await mutate({ action: "create", requestId: modal.id, name, email: String(form.get("email")), ...(logo && { logo }) }, "Workspace created.");
      if (result?.clientId && result.intakeKey) {
        setSelected(result.clientId);
        open({ type: "key", id: result.clientId, key: result.intakeKey });
        void load();
      }
    } else {
      const result = await mutate({ action: modal.type, client: modal.workspace.id, name, ...(modal.type === "rename" && logo !== undefined && { logo }) },
        modal.type === "archive" ? "Workspace archived." : "Workspace updated.");
      if (result) {
        setModal(undefined);
        if (modal.type === "archive" && selected === modal.workspace.id) setSelected("");
        else void load();
      }
    }
  }

  // The switch moves on the click. Saves run in order, and the last one reloads the real state.
  function save(show: (old: DashboardData) => DashboardData, payload: object, message: string) {
    loadNumber.current++;
    pendingSaves.current++;
    setData(old => old && show(old));
    saves.current = saves.current.then(async () => {
      await mutate(payload, message);
      if (!--pendingSaves.current) await load();
    });
  }

  function toggle(workspace: Workspace, feature: keyof typeof features, enabled: boolean) {
    save(old => ({ ...old, workspaces: old.workspaces.map(item => item.id === workspace.id ? { ...item, [`${feature}_enabled`]: enabled ? 1 : 0 } : item) }),
      { action: "feature", client: workspace.id, feature, enabled }, `${features[feature]} ${enabled ? "enabled" : "disabled"} for ${workspace.name}.`);
  }

  function toggleLock(enabled: boolean) {
    save(old => ({ ...old, subscriptions: old.subscriptions && { ...old.subscriptions, locked: enabled } }),
      { action: "subscriptionLock", enabled }, enabled ? "Subscription lock is on." : "Subscription lock is off. Every client can open their workspace.");
  }

  const title = modal?.type === "create" ? "Create workspace" : modal?.type === "rename" ? "Edit workspace"
    : modal?.type === "archive" ? "Delete workspace" : "Website intake key";

  return <main className="admin-layout">
    <a className="skip-link" href={`#${section}`}>Skip to content</a>
    <aside className="admin-sidebar">
      <a className="admin-brand" href={navigation.studioHref}><OrbitMark/><div>OrbitFlow<small>Administration</small></div></a>
      <nav aria-label="Admin navigation">
        {sections.map(({ id, name, icon: Icon }) => <a key={id} href={`#${id}`} aria-current={section === id ? "page" : undefined}>
          <Icon size={19}/>{name}{id === "inbox" && Boolean(data?.totals.enquiries) && <span aria-label={`${data?.totals.enquiries} new`}>{data?.totals.enquiries}</span>}
        </a>)}
      </nav>
      <a className="admin-signout" href="/logout"><LogOut size={18}/>Sign out</a>
    </aside>
    <div className="admin-content" id={section} tabIndex={-1}>
      {section === "inbox" ? <Inbox websiteHref={navigation.websiteHref} onNotice={setNotice}/> : section === "support" ? <HelpAndSupport/> : section === "whatsapp" ? <WhatsAppActivity onNotice={setNotice}/> : <>
        <header className="admin-heading">
          <div><h1>Dashboard</h1><p>{current ? `Traffic and activity for ${current.name}.` : "Traffic and activity across all workspaces."}</p></div>
          <div className="admin-scope">
            <select value={selected} onChange={e => setSelected(e.target.value)} aria-label="Show traffic and activity for">
              <option value="">All workspaces</option>{data?.workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
            <button type="button" className="admin-icon" aria-label="Refresh dashboard" title="Refresh dashboard" onClick={() => void load()}><RefreshCw size={17}/></button>
            {current && <a className="admin-secondary" href={`${clientHref}?client=${encodeURIComponent(current.id)}`}>Open portal <ArrowUpRight size={16}/></a>}
            <button type="button" className="admin-primary" onClick={() => open({ type: "create", id: crypto.randomUUID() })}><Plus size={18}/>New workspace</button>
          </div>
        </header>
        {error && <p className="admin-error" role="alert">{error}</p>}
        {!modal && mutationError && <p className="admin-error" role="alert">{mutationError}</p>}
        <section className="admin-stats" aria-label="Dashboard totals">
          <div><span>Workspaces <Building2 size={19}/></span><strong>{data ? numbers.format(data.totals.workspaces) : "—"}</strong><small>{data ? `Enabled: ${data.totals.whatsapp} WhatsApp · ${data.totals.tracking} tracking · ${data.totals.calling} calling` : "Loading workspaces"}</small></div>
          <div><span>Page views today <Globe size={19}/></span><strong>{data ? numbers.format(data.pageViews) : "—"}</strong><small>From visitors who allowed tracking</small></div>
          <div><span>Active visitors <Radio size={19}/></span><strong>{data ? numbers.format(data.activeVisitors) : "—"}</strong><small>In the last five minutes</small></div>
          <div><span>New enquiries <InboxIcon size={19}/></span><strong>{data ? numbers.format(data.totals.enquiries) : "—"}</strong><a href="#inbox">Open inbox <ArrowRight size={14}/></a></div>
        </section>
        <section className="admin-stats admin-subscriptions" aria-label="Subscriptions">
          <div><span>Subscribed clients <CreditCard size={19}/></span><strong>{data ? numbers.format(subscribed) : "—"}</strong><small>{data ? `Out of ${numbers.format(clients)} ${clients === 1 ? "client" : "clients"}` : "Loading clients"}</small></div>
          <div><span>Without a subscription <UserX size={19}/></span><strong>{data ? numbers.format(Math.max(0, clients - subscribed)) : "—"}</strong><small>Demo workspaces not counted</small></div>
          <div><span>Total revenue <IndianRupee size={19}/></span><strong>{data ? rupees.format(revenue) : "—"}</strong><small>{data && !data.subscriptions ? "Starts when online payment is connected" : data?.subscriptions?.test ? "Razorpay test mode, not real money" : abroad.length ? `Plus ${amounts.format(abroad.map(item => money(item.amount, item.currency)))} from abroad` : "Collected from subscriptions"}</small></div>
        </section>
        <section className="admin-card admin-lock">
          <div><h2 id="subscription-lock">Subscription lock</h2><p id="subscription-lock-text">{!data ? "Loading…" : !data.subscriptions ? "Starts when online payment is connected."
            : data.subscriptions.locked ? "Clients without a subscription see only the Subscribe page. You and demo workspaces always have access."
            : "Every client can open their workspace without a subscription."}</p></div>
          <label className="admin-switch"><input type="checkbox" role="switch" aria-labelledby="subscription-lock" aria-describedby="subscription-lock-text" checked={!!data?.subscriptions?.locked} disabled={!data?.subscriptions} onChange={e => toggleLock(e.target.checked)}/><span>{data?.subscriptions?.locked ? "On" : "Off"}</span></label>
        </section>
        <div className="admin-overview">
          <section className="admin-card">
            <div className="admin-card-head"><div><h2>Daily website traffic</h2><p>Page views over the last seven days, India time</p></div></div>
            {!data ? <p className="admin-empty">Loading traffic…</p> : <div className="admin-chart">
              {data.traffic.map(day => <div key={day.date}>
                <strong>{numbers.format(day.views)}</strong><span style={{ "--bar-height": `${day.views / maxViews * 100}%` } as React.CSSProperties}/>
                <small>{weekdays.format(new Date(day.date))} <span>{Number(day.date.slice(8))}</span></small>
              </div>)}
            </div>}
          </section>
          <section className="admin-card">
            <div className="admin-card-head"><div><h2>Activity log</h2><p>{current?.name ?? "All workspaces and website enquiries"}</p></div></div>
            {data?.activity.length ? <ol className="admin-activity" tabIndex={0} aria-label="Recent activity">{data.activity.map(entry => <li key={entry.id}>
              <div><strong>{labels[entry.action] ?? entry.action}</strong><small>{entry.workspace_name}</small></div>
              <time dateTime={new Date(entry.created_at).toISOString()}>{dates.format(entry.created_at)}</time>
            </li>)}</ol> : <p className="admin-empty">{data ? "No activity to show yet." : "Loading activity…"}</p>}
          </section>
        </div>
        <section className="admin-card admin-directory admin-features">
          <div className="admin-card-head"><div><h2>Workspaces</h2><p>Choose which features each client can see in their portal.</p></div><input type="search" placeholder="Search workspaces" aria-label="Search workspaces" value={filter} onChange={e => setFilter(e.target.value)}/></div>
          {!displayed.length ? <p className="admin-empty">{!data ? "Loading workspaces…" : filter ? "No matching workspaces." : "Create a workspace to get started."}</p> : <div className="admin-table-wrap">
            <table><thead><tr><th scope="col">Workspace</th><th scope="col">WhatsApp</th><th scope="col">AI tracking</th><th scope="col">AI calling</th><th scope="col">Actions</th></tr></thead>
            <tbody>{displayed.map(workspace => <tr key={workspace.id}>
              <td><button className="admin-workspace" type="button" aria-pressed={selected === workspace.id} onClick={() => setSelected(workspace.id)}><Building2 size={18}/><span>{workspace.name}{workspace.demo === 1 && <small>Demo workspace</small>}</span></button></td>
              <td data-label="WhatsApp"><label className="admin-switch"><input type="checkbox" role="switch" aria-label={`WhatsApp for ${workspace.name}`} checked={!!workspace.whatsapp_enabled} onChange={e => toggle(workspace, "whatsapp", e.target.checked)}/><span>{workspace.whatsapp_enabled ? "On" : "Off"}</span></label></td>
              <td data-label="AI tracking"><label className="admin-switch"><input type="checkbox" role="switch" aria-label={`AI tracking for ${workspace.name}`} checked={!!workspace.tracking_enabled} onChange={e => toggle(workspace, "tracking", e.target.checked)}/><span>{workspace.tracking_enabled ? "On" : "Off"}</span></label></td>
              <td data-label="AI calling"><label className="admin-switch"><input type="checkbox" role="switch" aria-label={`AI calling for ${workspace.name}`} checked={!!workspace.calling_enabled} disabled={!!workspace.demo} onChange={e => toggle(workspace, "calling", e.target.checked)}/><span>{workspace.demo ? "Demo" : workspace.calling_enabled ? "On" : "Off"}</span></label></td>
              <td><div className="admin-table-actions"><a className="admin-icon" href={`${clientHref}?client=${workspace.id}`} aria-label={`Open ${workspace.name} in client portal`} title="Open client portal"><ArrowUpRight size={17}/></a><button type="button" className="admin-icon" aria-label={`Edit ${workspace.name}`} title="Edit workspace" onClick={() => open({ type: "rename", workspace })}><Pencil size={16}/></button><button type="button" className="admin-icon admin-delete" aria-label={`Delete ${workspace.name}`} title="Delete workspace" onClick={() => open({ type: "archive", workspace })}><Trash2 size={16}/></button></div></td>
            </tr>)}</tbody></table>
          </div>}
        </section>
        <section className="admin-card admin-directory admin-archived" aria-labelledby="archived-workspaces">
          <div className="admin-card-head"><div><h2 id="archived-workspaces">Archived workspaces</h2><p>Restore a workspace to recover its records and member access.</p></div></div>
          {data?.archivedWorkspaces.length ? <div className="admin-table-wrap">
            <table><thead><tr><th scope="col">Workspace</th><th scope="col">Archived</th><th scope="col">Action</th></tr></thead>
              <tbody>{data.archivedWorkspaces.map(workspace => <tr key={workspace.id}>
                <td><strong>{workspace.name}</strong></td>
                <td>{workspace.archived_at ? dates.format(workspace.archived_at) : "—"}</td>
                <td><button type="button" className="admin-restore" disabled={busy}
                  onClick={async () => {
                    if (await mutate({ action: "restore", client: workspace.id }, "Workspace restored. Member access is available again.")) void load();
                  }}><RotateCcw size={16}/>Restore</button></td>
              </tr>)}</tbody></table>
          </div> : <p className="admin-empty">{data ? "No archived workspaces." : "Loading archived workspaces…"}</p>}
        </section>
      </>}
    </div>
    <NoticeToast notice={notice} onShown={noticeShown} theme="light"/>
    <WorkspaceDialog open={!!modal} onOpenChange={value => { if (!value && !busy) setModal(undefined); }} className="admin-dialog">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{modal?.type === "archive"
          ? "This removes member access and pauses calling. You can restore the workspace and its records from Archived workspaces."
          : modal?.type === "key" ? "Copy this key for the client’s server-side enquiry form. It will only be shown here once."
          : modal?.type === "create" ? "Create the workspace and grant access to the client’s sign-in email."
          : "Update the name and logo shown across the workspace."}</DialogDescription></DialogHeader>
        {mutationError && <p className="admin-error" role="alert">{mutationError}</p>}
        {modal?.type === "key" ? <div className="admin-key">
          <code>/api/intake/{modal.id}</code><textarea aria-label="Website intake key" readOnly value={modal.key} rows={3}/>
          <button className="admin-primary" type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(modal.key); setNotice("Intake key copied."); setModal(undefined); }
            catch { setMutationError("Select and copy the key above."); }
          }}>Copy key and close</button>
        </div> : modal && <form className="admin-form" onSubmit={submit}>
          <label>{modal.type === "archive" ? `Type ${modal.workspace.name} to confirm` : "Workspace name"}
            <input name="name" required minLength={2} maxLength={160} defaultValue={modal.type === "rename" ? modal.workspace.name : ""}/></label>
          {modal.type === "create" && <label>Client sign-in email<input type="email" name="email" required maxLength={254}/></label>}
          {modal.type !== "archive" && <LogoField workspace={modal.type === "rename" ? modal.workspace : undefined} value={logo} onChange={setLogo} choosing={choosingTheme} onChoosing={setChoosingTheme}/>}
          <button type="submit" className={modal.type === "archive" ? "admin-danger" : "admin-primary"} disabled={busy || choosingTheme}>
            {busy ? "Saving…" : modal.type === "archive" ? "Delete workspace" : modal.type === "rename" ? "Save changes" : "Create workspace"}
          </button>
        </form>}
      </WorkspaceDialog>
  </main>;
}
