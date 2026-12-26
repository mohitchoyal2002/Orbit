"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { AlertTriangle } from "lucide-react";
import NoticeToast from "@/components/notice-toast";
import { Skeleton } from "@/components/ui/skeleton";
import WorkspaceNav from "@/components/workspace-nav";
import { signInPath } from "@/lib/auth-paths";
import type { ActiveWorkspace } from "@/lib/operations-access";
import type { SiteNavigation } from "@/lib/site-domains";
import { leaveIfLocked } from "@/lib/subscription";
import type { WorkspaceWhatsApp } from "@/lib/whatsapp";
import { accountProblem, accountProblems, formatPhone } from "@/lib/whatsapp-shared";
import Campaigns from "./campaigns";
import Chats from "./chats";
import Connect from "./connect";
import NumberSettings from "./number";
import Templates from "./templates";

export type Result<T = object> = Partial<T> & { error?: string };
export type Act = <T = object>(payload: Record<string, unknown>, success?: string) => Promise<Result<T>>;

const tabs = [{ id: "chats", name: "Chats" }, { id: "campaigns", name: "Campaigns" }, { id: "templates", name: "Templates" }, { id: "number", name: "Number" }] as const;
const watchHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};
const manager = "https://business.facebook.com/wa/manage/home/";

export default function WhatsAppWorkspace({ navigation, workspace, owner }: { navigation: SiteNavigation; workspace: ActiveWorkspace; owner: boolean }) {
  const [data, setData] = useState<WorkspaceWhatsApp>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const hash = useSyncExternalStore(watchHash, () => window.location.hash.slice(1), () => "");
  const tab = tabs.find(item => item.id === hash)?.id ?? "chats";
  const noticeShown = useCallback(() => setNotice(""), []);
  const client = workspace.id;

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/whatsapp?client=${client}`, { cache: "no-store", signal });
      const result = await response.json() as WorkspaceWhatsApp & { error?: string };
      if (response.status === 401) {
        window.location.replace(signInPath(window.location.pathname + window.location.search));
        return;
      }
      if (leaveIfLocked(response, client)) return;
      if (!response.ok) throw new Error(result.error || "WhatsApp could not be loaded.");
      if (!signal?.aborted) { setData(result); setError(""); }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : "WhatsApp could not be loaded.");
    }
  }, [client]);

  const act = useCallback(async <T,>(payload: Record<string, unknown>, success = ""): Promise<Result<T>> => {
    try {
      const response = await fetch("/api/whatsapp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client, ...payload }), signal: AbortSignal.timeout(60000) });
      const result = await response.json() as Result<T>;
      if (!response.ok) return { error: result.error || "That didn’t work. Try again." } as Result<T>;
      if (success) setNotice(success);
      return result;
    } catch { return { error: "OrbitFlow couldn’t be reached. Check your internet and try again." } as Result<T>; }
  }, [client]);

  const sending = !!data?.campaigns.some(item => item.status === "sending");
  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      if (sending) await act({ action: "continue" });
      await load(controller.signal);
    };
    const first = window.setTimeout(() => void load(controller.signal), 0);
    const timer = window.setInterval(() => void refresh(), sending ? 4000 : 20000);
    return () => { controller.abort(); window.clearTimeout(first); window.clearInterval(timer); };
  }, [act, load, sending]);

  const connection = data?.connection;
  const connected = !!connection && connection.status !== "disconnected";
  const reload = useCallback(() => load(), [load]);

  return <main className="op-page shell">
    <WorkspaceNav active="whatsapp" owner={owner} {...navigation} clientId={client} brand={workspace} tracking={!!workspace.tracking_enabled} whatsapp={!!workspace.whatsapp_enabled} calling={!!workspace.calling_enabled} subscribed={!!workspace.subscribed}/>
    <header className="ws-header wa-header" id="workspace-content" tabIndex={-1}>
      <div><h1>WhatsApp</h1><p>{connected ? <><span className="wa-number">{formatPhone(connection.display_phone)}</span>{connection.verified_name && ` · ${connection.verified_name}`}</> : `Chat and send offers from ${workspace.name}’s own number.`}</p></div>
      {connected && <nav className="wa-tabs" aria-label="WhatsApp">{tabs.map(item => <a key={item.id} href={`#${item.id}`} aria-current={tab === item.id ? "page" : undefined}>
        {item.name}{item.id === "chats" && data.unread > 0 && <span className="wa-count"><span aria-hidden="true">{data.unread}</span><span className="sr-only">, {data.unread} unread</span></span>}</a>)}</nav>}
    </header>
    {error && <div role="alert" className="op-error">{error}<button type="button" onClick={() => void load()}>Try again</button></div>}
    <NoticeToast notice={notice} onShown={noticeShown} theme="dark"/>
    {!data ? !error && <div className="op-loading"><Skeleton className="h-12 w-full"/><Skeleton className="h-96 w-full"/></div>
      : !connected ? <Connect setup={data.setup} owner={owner} returning={!!connection} act={act} onConnected={reload}/> : <>
        {connection.status === "needs_pin" && <PinForm needed={connection.error_code === "pin"} act={act} onSaved={reload}/>}
        {connection.status === "attention" && tab !== "number" && <Problem code={connection.error_code}/>}
        {tab === "chats" && <Chats client={client} templates={data.templates} act={act} onRead={reload}/>}
        {tab === "campaigns" && <Campaigns data={data} business={connection.verified_name || workspace.name} act={act} reload={reload}/>}
        {tab === "templates" && <Templates templates={data.templates} business={connection.verified_name || workspace.name} act={act} reload={reload}/>}
        {tab === "number" && <NumberSettings connection={connection} setup={data.setup} act={act} reload={reload}/>}
      </>}
  </main>;
}

export function Problem({ code }: { code: string | null }) {
  const problem = accountProblem(code ?? "") ?? (code && code in accountProblems ? code as keyof typeof accountProblems : null);
  const outside = problem === "payment" || problem === "restricted";
  return <div className="wa-problem" role="status"><AlertTriangle size={20} aria-hidden="true"/>
    <p><strong>Sending has stopped.</strong> {problem ? accountProblems[problem] : "Check your number."}</p>
    {outside ? <a className="ws-open" href={manager} target="_blank" rel="noreferrer">Open WhatsApp Manager</a> : <a className="ws-open" href="#number">Open Number</a>}
  </div>;
}

function PinForm({ needed, act, onSaved }: { needed: boolean; act: Act; onSaved: () => Promise<void> }) {
  const [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await act({ action: "register", ...(pin ? { pin } : {}) }, "Your number is ready.");
    setError(result.error ?? "");
    await onSaved();
    setBusy(false);
  }
  return <form className="ws-panel wa-pin" onSubmit={submit}>
    <div><h2>One more step</h2><p>{needed ? "This number already has a two-step PIN in WhatsApp. Enter it to finish connecting." : "WhatsApp hasn’t switched on this number yet. Try again to finish connecting."}</p></div>
    {needed && <div className="wa-field"><label htmlFor="wa-pin">6-digit PIN</label>
      <input id="wa-pin" className="wa-input" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={pin} aria-describedby="wa-pin-error" onChange={event => setPin(event.target.value.replace(/\D/g, ""))}/></div>}
    <button className="button button-primary" disabled={busy || (needed && pin.length !== 6)}>{busy ? "Checking…" : "Finish connecting"}</button>
    <p id="wa-pin-error" className="wa-note" role="alert">{error}</p>
  </form>;
}
