"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AlertCircle, ArrowLeft, Check, CheckCheck, Clock, Download, FileText, MessageSquarePlus, Search, SendHorizontal } from "lucide-react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import WorkspaceDialog from "@/components/workspace-dialog";
import type { WhatsAppThread } from "@/lib/whatsapp-messages";
import { failureReason, formatPhone, mediaLabels, REPLY_LIMIT, REPLY_WINDOW, type WhatsAppChat, type WhatsAppMessage, type WhatsAppTemplate } from "@/lib/whatsapp-shared";
import { WhatsAppText } from "./preview";
import TemplateFields, { draftReady, draftText, emptyDraft, type Draft } from "./template-fields";
import type { Act } from "./workspace";

const zone = "Asia/Kolkata";
const time = new Intl.DateTimeFormat("en-IN", { timeZone: zone, hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-IN", { timeZone: zone, day: "numeric", month: "long" });
const short = new Intl.DateTimeFormat("en-IN", { timeZone: zone, day: "numeric", month: "short" });
const dayKey = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });
const dayLabel = (at: number, now: number) => dayKey(at) === dayKey(now) ? "Today" : dayKey(at) === dayKey(now - 86400000) ? "Yesterday" : day.format(at);
const marks: Record<string, { Icon: typeof Check; label: string }> = {
  queued: { Icon: Clock, label: "Sending" }, retry: { Icon: Clock, label: "Waiting to send" }, sending: { Icon: Clock, label: "Sending" }, sent: { Icon: Check, label: "Sent" },
  delivered: { Icon: CheckCheck, label: "Delivered" }, read: { Icon: CheckCheck, label: "Read" },
  failed: { Icon: AlertCircle, label: "Not sent" }, cancelled: { Icon: AlertCircle, label: "Not sent" }, needs_review: { Icon: AlertCircle, label: "Not confirmed" },
};
type Waiting = { contact: string; requestId: string; text: string };

export default function Chats({ client, templates, act, onRead }: { client: string; templates: WhatsAppTemplate[]; act: Act; onRead: () => Promise<void> }) {
  const [chats, setChats] = useState<WhatsAppChat[]>();
  const [thread, setThread] = useState<WhatsAppThread | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [open, setOpen] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [choosing, setChoosing] = useState(false);
  const sequence = useRef(0), panel = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const turn = ++sequence.current;
    const query = new URLSearchParams({ client, view: "chats", ...(open ? { contact: open } : {}), ...(search.trim() ? { q: search.trim() } : {}) });
    try {
      const response = await fetch(`/api/whatsapp?${query}`, { cache: "no-store" });
      const result = await response.json() as { chats: WhatsAppChat[]; thread: WhatsAppThread | null; error?: string };
      if (turn !== sequence.current) return;
      if (!response.ok) throw new Error(result.error || "Chats could not be loaded.");
      const unread = !!open && !!result.chats.find(item => item.id === open)?.unread;
      setChats(result.chats.map(item => item.id === open ? { ...item, unread: 0 } : item));
      setThread(result.thread);
      setLoadedAt(Date.now());
      setError("");
      if (unread) { await act({ action: "read", contact: open }); void onRead(); }
    } catch (err) {
      if (turn === sequence.current) setError(err instanceof Error ? err.message : "Chats could not be loaded.");
    }
  }, [act, client, onRead, open, search]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), search ? 200 : 0);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 6000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load, search]);

  const show = (id: string) => {
    if (id === open) return;
    setThread(null);
    setOpen(id);
  };
  // Small screens show one side at a time, so an opened chat is brought up to the top.
  useEffect(() => { if (open && window.matchMedia("(max-width: 900px)").matches) panel.current?.scrollIntoView({ block: "start" }); }, [open]);
  const current = thread?.contact.id === open ? thread : null;

  return <>
    {error && <div role="alert" className="op-error">{error}<button type="button" onClick={() => void load()}>Try again</button></div>}
    <div ref={panel} className="ws-panel wa-chats" data-open={open ? "" : undefined}>
      <section className="wa-list" aria-label="Chats">
        <div className="wa-list-head">
          <div className="wa-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Search chats" placeholder="Search" maxLength={60} value={search} onChange={event => setSearch(event.target.value)}/></div>
          <button type="button" className="ws-open wa-new" onClick={() => setChoosing(true)}><MessageSquarePlus size={17} aria-hidden="true"/>New chat</button>
        </div>
        {!chats ? <div className="wa-list-loading"><Skeleton className="h-14 w-full"/><Skeleton className="h-14 w-full"/><Skeleton className="h-14 w-full"/></div>
          : !chats.length ? <p className="wa-empty">{search ? "No chats match that." : "No chats yet. When a customer writes to your number, the message shows here."}</p>
          : <ul>{chats.map(chat => <li key={chat.id}><button type="button" aria-current={chat.id === open || undefined} onClick={() => show(chat.id)}>
            <strong>{chat.name}</strong>
            {chat.last_message_at && <time dateTime={new Date(chat.last_message_at).toISOString()}>{dayKey(chat.last_message_at) === dayKey(loadedAt) ? time.format(chat.last_message_at) : short.format(chat.last_message_at)}</time>}
            <span className="wa-last">{chat.last && <>{chat.last.direction !== "inbound" && "You: "}<WhatsAppText text={chat.last.body || mediaLabels[chat.last.kind] || ""}/></>}</span>
            {chat.unread > 0 && <span className="wa-count"><span aria-hidden="true">{chat.unread}</span><span className="sr-only">{chat.unread} unread</span></span>}
          </button></li>)}</ul>}
      </section>
      <section className="wa-thread" aria-label={current ? `Chat with ${current.contact.name}` : "Chat"}>
        {!open ? <p className="wa-empty">Choose a chat to read and reply.</p>
          : !current ? !error && <div className="wa-list-loading"><Skeleton className="h-14 w-full"/><Skeleton className="h-40 w-full"/></div>
          : <Thread key={open} client={client} thread={current} loadedAt={loadedAt} templates={templates} act={act} reload={load} onBack={() => setOpen("")}/>}
      </section>
    </div>
    <NewChat client={client} open={choosing} onOpenChange={setChoosing} act={act} onChosen={id => { setChoosing(false); setSearch(""); show(id); }}/>
  </>;
}

function Thread({ client, thread, loadedAt, templates, act, reload, onBack }: { client: string; thread: WhatsAppThread; loadedAt: number; templates: WhatsAppTemplate[]; act: Act; reload: () => Promise<void>; onBack: () => void }) {
  const { contact, messages } = thread;
  const [text, setText] = useState(""), [draft, setDraft] = useState<Draft>(emptyDraft);
  const [useTemplate, setUseTemplate] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const scroller = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), waiting = useRef<Waiting | null>(null);
  const windowOpen = !!contact.last_inbound_at && loadedAt - contact.last_inbound_at < REPLY_WINDOW;
  const stopped = !!contact.opted_out_at && contact.opted_out_at >= (contact.last_inbound_at ?? 0);
  const canReply = windowOpen && !stopped;
  const usable = contact.opted_out_at ? [] : templates.filter(item => item.status === "APPROVED" && item.sendable && (item.category !== "MARKETING" || contact.offers));
  const template = usable.find(item => item.id === draft.template);
  const templateMode = !canReply || useTemplate;
  const lastId = messages.at(-1)?.id;

  // The newest message stays in view when one arrives and when the form below takes up more room.
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [lastId, templateMode, draft.template]);

  // The same request ID is reused after a lost connection, so a retry can't send the message twice.
  async function send(payload: Record<string, unknown>, content: string) {
    if (waiting.current?.text !== content) waiting.current = { contact: contact.id, requestId: crypto.randomUUID(), text: content };
    setBusy(true);
    const result = await act<{ status: string }>({ ...payload, contact: contact.id, requestId: waiting.current.requestId });
    if (result.error) setError(result.error);
    else { waiting.current = null; setError(""); setText(""); setDraft(emptyDraft); setUseTemplate(false); }
    await reload();
    setBusy(false);
    if (!result.error) requestAnimationFrame(() => field.current?.focus());
  }
  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    if (templateMode) { if (draftReady(draft, template)) void send({ action: "sendTemplate", template: draft.template, values: draft.values }, JSON.stringify(draft)); }
    else if (text.trim()) void send({ action: "reply", text: text.trim() }, text.trim());
  }
  function onKeyDown(event: KeyboardEvent) {
    // On phones the Enter key adds a line, as it does in WhatsApp.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    submit();
  }

  return <>
    <header className="wa-thread-head">
      <button type="button" className="ws-open wa-back" aria-label="Back to chats" onClick={onBack}><ArrowLeft size={18} aria-hidden="true"/></button>
      <div><h2>{contact.name}</h2>{contact.phone && formatPhone(contact.phone) !== contact.name && <p>{formatPhone(contact.phone)}</p>}</div>
      {contact.opted_out_at && <span className="ws-status">Opted out</span>}
    </header>
    <div className="wa-messages" ref={scroller} tabIndex={0} role="log" aria-label="Messages">
      {!messages.length && <p className="wa-empty">No messages yet. Send a template to start the chat.</p>}
      {messages.map((message, index) => <Fragment key={message.id}>
        {(!index || dayKey(messages[index - 1].created_at) !== dayKey(message.created_at)) && <p className="wa-day">{dayLabel(message.created_at, loadedAt)}</p>}
        <Message client={client} message={message}/>
      </Fragment>)}
    </div>
    <form className="wa-composer" onSubmit={submit}>
      {!canReply && <p className="wa-help">{stopped ? "They asked you to stop. You can reply if they message you again."
        : contact.last_inbound_at ? "It’s been over 24 hours since their last message. WhatsApp only allows a template now." : "WhatsApp only allows a template until they reply to you."}</p>}
      {templateMode ? !stopped && (usable.length ? <>
        <TemplateFields id="wa-reply" templates={usable} draft={draft} onChange={setDraft}/>
        {template && <p className="wa-bubble wa-bubble-out"><WhatsAppText text={draftText(draft, template, contact.name)}/></p>}
        <div className="wa-composer-actions">
          {canReply && <button type="button" className="button button-outline" onClick={() => setUseTemplate(false)}>Write a reply</button>}
          <button className="button button-primary" disabled={busy || !draftReady(draft, template)}>{busy ? "Sending…" : "Send template"}</button>
        </div>
      </> : <p className="wa-help">{templates.some(item => item.status === "APPROVED") ? "None of your templates can go to this contact. Offers need their recorded permission." : <>You don’t have an approved template yet. <a href="#templates">Create one</a></>}
        {canReply && <> <button type="button" className="wa-link" onClick={() => setUseTemplate(false)}>Write a reply</button></>}</p>)
        : <div className="wa-reply">
          <button type="button" className="ws-open wa-square" aria-label="Use a template" title="Use a template" onClick={() => setUseTemplate(true)}><FileText size={18} aria-hidden="true"/></button>
          <textarea ref={field} aria-label={`Message ${contact.name}`} rows={1} maxLength={REPLY_LIMIT} placeholder="Write a message" value={text} onChange={event => { setText(event.target.value); setError(""); }} onKeyDown={onKeyDown}/>
          <button className="button button-primary wa-square" aria-label="Send" title="Send" disabled={busy || !text.trim()}><SendHorizontal size={18} aria-hidden="true"/></button>
        </div>}
      <p className="wa-note" role="alert">{error}</p>
    </form>
  </>;
}

function Message({ client, message }: { client: string; message: WhatsAppMessage }) {
  const mine = message.direction !== "inbound", mark = mine ? marks[message.status] : undefined;
  const problem = ["failed", "cancelled", "needs_review"].includes(message.status);
  const url = `/api/whatsapp/media?client=${client}&message=${message.id}`, label = mediaLabels[message.kind];
  return <div className={mine ? "wa-message wa-mine" : "wa-message"} data-problem={problem || undefined}>
    <div className={mine ? "wa-bubble wa-bubble-out" : "wa-bubble"}>
      <span className="sr-only">{mine ? "You: " : "Them: "}</span>
      {message.media ? ["image", "sticker"].includes(message.kind)
        // Files come from our own signed-in endpoint, so the image optimiser can't fetch them.
        // eslint-disable-next-line @next/next/no-img-element
        ? <a href={url} target="_blank" rel="noreferrer"><img className="wa-photo" src={url} alt={message.body || label} loading="lazy"/></a>
        : message.kind === "audio" ? <audio controls preload="none" src={url} aria-label={label}/>
        : <a className="wa-file" href={url} target="_blank" rel="noreferrer"><Download size={17} aria-hidden="true"/>{message.kind === "document" && message.body ? message.body : `Open ${label.toLowerCase()}`}</a>
        : label && <em className="wa-kind">{label}</em>}
      {message.body && message.kind !== "document" && <p><WhatsAppText text={message.body}/></p>}
      <span className="wa-meta">{message.campaign > 0 && <span>Campaign</span>}{message.direction === "app" && <span>From your phone</span>}
        <time dateTime={new Date(message.created_at).toISOString()}>{time.format(message.created_at)}</time>
        {mark && <><mark.Icon size={15} aria-hidden="true" data-read={message.status === "read" || undefined}/><span className="sr-only">{mark.label}</span></>}</span>
    </div>
    {problem && <p className="wa-problem-text">{message.status === "needs_review" ? "" : "Not sent. "}{failureReason(message.error_code)}</p>}
  </div>;
}

function NewChat({ client, open, onOpenChange, act, onChosen }: { client: string; open: boolean; onOpenChange: (open: boolean) => void; act: Act; onChosen: (id: string) => void }) {
  const [search, setSearch] = useState(""), [people, setPeople] = useState<{ id: string; name: string; phone: string }[]>(), [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/whatsapp?${new URLSearchParams({ client, view: "people", q: search.trim() })}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json() as { people: typeof people; error?: string };
        if (!response.ok) throw new Error(result.error);
        setPeople(result.people);
        setError("");
      } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error && err.message ? err.message : "Contacts could not be loaded."); }
    }, search ? 200 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [client, open, search]);
  async function choose(lead: string) {
    const result = await act<{ contact: string }>({ action: "openChat", lead });
    if (result.contact) onChosen(result.contact);
    else setError(result.error ?? "That chat could not be opened.");
  }
  return <WorkspaceDialog open={open} onOpenChange={onOpenChange} className="op-dialog wa-people">
    <DialogHeader><DialogTitle>New chat</DialogTitle><DialogDescription>Leads with a phone number and a recorded WhatsApp opt-in.</DialogDescription></DialogHeader>
    <div className="wa-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="Search leads" placeholder="Name or phone number" maxLength={60} value={search} onChange={event => setSearch(event.target.value)}/></div>
    {error && <p className="op-error" role="alert">{error}</p>}
    {people && (people.length ? <ul>{people.map(person => <li key={person.id}><button type="button" onClick={() => void choose(person.id)}><strong>{person.name}</strong><span>{formatPhone(person.phone)}</span></button></li>)}</ul>
      : <p className="wa-help">{search ? "No one matches that." : "No leads have agreed to WhatsApp messages yet."}</p>)}
  </WorkspaceDialog>;
}
