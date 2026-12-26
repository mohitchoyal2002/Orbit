"use client";

import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Copy, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import WorkspaceDialog from "@/components/workspace-dialog";
import { blankName, BODY_LIMIT, fillTemplate, languageName, STOP_FOOTER, templateLanguages, templateProblem, templateReasons, templateStatus, templateVariables, type TemplateButton, type WhatsAppTemplate } from "@/lib/whatsapp-shared";
import { MessagePreview, WhatsAppText } from "./preview";
import type { Act } from "./workspace";

type Form = { title: string; category: "MARKETING" | "UTILITY"; language: string; header: string; body: string; examples: Record<string, string>; buttons: TemplateButton[] };
const blankForm: Form = { title: "", category: "MARKETING", language: "en", header: "", body: "", examples: {}, buttons: [] };
const examples: { label: string; form: Partial<Form> }[] = [
  { label: "Special offer", form: { title: "Special offer", category: "MARKETING", header: "An offer for you", body: "Hi {{name}}, get {{offer}} on your next booking with us until {{date}}. Reply here if you would like to use it.", examples: { offer: "20% off", date: "31 January" } } },
  { label: "New service", form: { title: "New service", category: "MARKETING", header: "", body: "Hi {{name}}, you can now book {{service}} with us from {{date}}. Reply here and we will find you a time.", examples: { service: "evening appointments", date: "5 January" } } },
  { label: "Appointment reminder", form: { title: "Appointment reminder", category: "UTILITY", header: "", body: "Hi {{name}}, this is a reminder of your appointment on {{date}} at {{time}}. Reply here if you need to change it.", examples: { date: "12 January", time: "4:30 pm" } } },
];
const inserts = ["name", "offer", "date", "price"];
const kinds = { website: "Open a website", call: "Call a number", reply: "Quick reply" };

export default function Templates({ templates, business, act, reload }: { templates: WhatsAppTemplate[]; business: string; act: Act; reload: () => Promise<void> }) {
  const [form, setForm] = useState<Form | null>(null), [removing, setRemoving] = useState<WhatsAppTemplate | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");

  async function run(payload: Record<string, unknown>, done: string) {
    setBusy(true);
    const result = await act(payload, done);
    setError(result.error ?? "");
    await reload();
    setBusy(false);
    return !result.error;
  }
  if (form) return <Editor form={form} onChange={setForm} business={business} busy={busy} error={error} onClose={() => { setForm(null); setError(""); }}
    onSubmit={async () => { if (await run({ action: "createTemplate", ...form }, "Sent to WhatsApp for review.")) setForm(null); }}/>;

  return <>
    <section className="ws-panel wa-templates" aria-labelledby="wa-templates">
      <div className="wa-section-head"><div><h2 id="wa-templates">Templates</h2><p>WhatsApp reviews each template before you can send it. This can take up to 24 hours.</p></div>
        <div className="ws-actions"><button type="button" className="button button-outline ws-icon-button" aria-label="Refresh templates" title="Refresh templates" disabled={busy} onClick={() => void run({ action: "syncTemplates" }, "Templates are up to date.")}><RefreshCw size={17} aria-hidden="true"/></button>
          <button type="button" className="button button-primary" onClick={() => { setError(""); setForm(blankForm); }}><Plus size={17} aria-hidden="true"/>New template</button></div></div>
      {error && <p className="wa-note" role="alert">{error}</p>}
      {templates.length ? <ul>{templates.map(item => {
        const state = templateStatus[item.status] ?? { label: item.status.toLowerCase().replaceAll("_", " "), tone: "lost" };
        return <li key={item.id}>
          <div className="wa-template-text"><div className="wa-template-name"><h3>{item.title}</h3><span className={`ws-status ws-status-${state.tone}`}>{state.label}</span></div>
            <p>{item.category === "UTILITY" ? "Update" : item.category === "MARKETING" ? "Marketing" : "Login code"} · {languageName(item.language)}</p>
            <p className="wa-template-body">{item.body ? <WhatsAppText text={item.body}/> : "This template has no text."}</p>
            {item.reason && <p className="wa-note">{templateReasons[item.reason] ?? "WhatsApp didn’t approve it. Open WhatsApp Manager for details."}</p>}
            {!item.sendable && item.status === "APPROVED" && <p className="wa-help">It uses a photo or another part OrbitFlow can’t fill yet, so send this one from WhatsApp Manager.</p>}</div>
          <div className="wa-template-actions">
            <button type="button" className="ws-open wa-square" aria-label={`Copy ${item.title} into a new template`} title="Copy into a new template" onClick={() => { setError(""); setForm({
              title: item.title, category: item.category === "UTILITY" ? "UTILITY" : "MARKETING", language: templateLanguages.find(language => language.code === item.language)?.code ?? "en",
              header: item.header, body: item.body, examples: {}, buttons: item.buttons.slice(0, 3) }); }}><Copy size={17} aria-hidden="true"/></button>
            <button type="button" className="ws-open wa-square" aria-label={`Delete ${item.title}`} title="Delete" onClick={() => setRemoving(item)}><Trash2 size={17} aria-hidden="true"/></button></div>
        </li>;
      })}</ul> : <p className="wa-help wa-none">No templates yet. Start with an example or write your own.</p>}
      {!templates.length && <div className="wa-chips">{examples.map(item => <button key={item.label} type="button" className="ws-open" onClick={() => setForm({ ...blankForm, ...item.form })}>{item.label}</button>)}</div>}
    </section>
    <WorkspaceDialog open={!!removing} onOpenChange={value => { if (!value && !busy) setRemoving(null); }} className="op-dialog wa-confirm">
      <DialogHeader><DialogTitle>Delete “{removing?.title}”?</DialogTitle><DialogDescription>It is deleted from your WhatsApp account too. You can’t reuse the same template name for 30 days.</DialogDescription></DialogHeader>
      <div className="wa-dialog-actions"><button type="button" className="button button-outline" disabled={busy} onClick={() => setRemoving(null)}>Keep it</button>
        <button type="button" className="button button-primary" disabled={busy} onClick={async () => { if (removing) await run({ action: "deleteTemplate", id: removing.id }, "Template deleted."); setRemoving(null); }}>{busy ? "Deleting…" : "Delete"}</button></div>
    </WorkspaceDialog>
  </>;
}

function Editor({ form, onChange, business, busy, error, onClose, onSubmit }: { form: Form; onChange: (form: Form) => void; business: string; busy: boolean; error: string; onClose: () => void; onSubmit: () => Promise<void> }) {
  const field = useRef<HTMLTextAreaElement>(null), [checked, setChecked] = useState(false);
  const set = (part: Partial<Form>) => onChange({ ...form, ...part });
  const names = templateVariables(form.body).filter(name => name !== "name" && !/^\d+$/.test(name));
  const problem = templateProblem(form.body);
  const setButton = (index: number, part: Partial<TemplateButton>) => set({ buttons: form.buttons.map((item, at) => at === index ? { ...item, ...part } : item) });

  function insert(name: string) {
    const at = field.current?.selectionStart ?? form.body.length, blank = `{{${name}}}`;
    set({ body: `${form.body.slice(0, at)}${blank}${form.body.slice(field.current?.selectionEnd ?? at)}` });
    requestAnimationFrame(() => { field.current?.focus(); field.current?.setSelectionRange(at + blank.length, at + blank.length); });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (problem) { field.current?.focus(); return; }
    void onSubmit();
  }

  return <div className="wa-layout">
    <form className="ws-panel wa-compose" onSubmit={submit}>
      <div className="wa-editor-head"><button type="button" className="ws-open wa-square" aria-label="Back to templates" onClick={onClose}><ArrowLeft size={18} aria-hidden="true"/></button><h2>New template</h2></div>
      <div className="wa-chips"><span>Examples</span>{examples.map(item => <button key={item.label} type="button" className="ws-open" onClick={() => onChange({ ...blankForm, language: form.language, ...item.form })}>{item.label}</button>)}</div>
      <div className="wa-field"><label htmlFor="wa-title">Name</label><input id="wa-title" className="wa-input" required minLength={2} maxLength={60} value={form.title} placeholder="Diwali offer" aria-describedby="wa-title-help" onChange={event => set({ title: event.target.value })}/><small id="wa-title-help">Only you see this.</small></div>
      <div className="wa-pair">
        <div className="wa-field"><span id="wa-category">Type</span>
          <Select value={form.category} onValueChange={value => set({ category: value as Form["category"] })}><SelectTrigger aria-labelledby="wa-category"><SelectValue/></SelectTrigger>
            <SelectContent><SelectItem value="MARKETING">Marketing</SelectItem><SelectItem value="UTILITY">Update</SelectItem></SelectContent></Select>
          <small>{form.category === "MARKETING" ? "Offers, launches and invitations." : "Reminders and news about something they booked."}</small></div>
        <div className="wa-field"><span id="wa-language">Language</span>
          <Select value={form.language} onValueChange={value => set({ language: value })}><SelectTrigger aria-labelledby="wa-language"><SelectValue/></SelectTrigger>
            <SelectContent>{templateLanguages.map(item => <SelectItem key={item.code} value={item.code}>{item.name}</SelectItem>)}</SelectContent></Select></div>
      </div>
      <div className="wa-field"><label htmlFor="wa-heading">Heading <span>(optional)</span></label><input id="wa-heading" className="wa-input" maxLength={60} value={form.header} onChange={event => set({ header: event.target.value })}/></div>
      <div className="wa-field">
        <label htmlFor="wa-body">Message</label>
        <textarea ref={field} id="wa-body" rows={6} maxLength={BODY_LIMIT} required value={form.body} aria-invalid={checked && !!problem} aria-describedby="wa-body-help wa-body-error" placeholder="Hi {{name}}, …" onChange={event => set({ body: event.target.value })}/>
        <div className="wa-chips"><span>Add a blank</span>{inserts.map(name => <button key={name} type="button" className="ws-open" onClick={() => insert(name)}>{name === "name" ? "Contact’s name" : blankName(name)}</button>)}</div>
        <small id="wa-body-help">{form.body.length} of {BODY_LIMIT} characters. You fill in the blanks each time you send. The name fills itself.</small>
        <p id="wa-body-error" className="wa-note" role="alert">{checked && problem}</p>
      </div>
      {names.length > 0 && <fieldset className="wa-blanks"><legend>Examples for WhatsApp’s review</legend>
        {names.map(name => <div className="wa-field" key={name}><label htmlFor={`wa-example-${name}`}>{blankName(name)}</label><input id={`wa-example-${name}`} className="wa-input" required maxLength={100} value={form.examples[name] ?? ""} onChange={event => set({ examples: { ...form.examples, [name]: event.target.value } })}/></div>)}</fieldset>}
      <fieldset className="wa-buttons"><legend>Buttons <span>(optional)</span></legend>
        {form.buttons.map((button, index) => <div className="wa-button-row" key={index}>
          <Select value={button.type} onValueChange={value => setButton(index, { type: value as TemplateButton["type"], value: "" })}><SelectTrigger aria-label={`Button ${index + 1} type`}><SelectValue/></SelectTrigger>
            <SelectContent>{Object.entries(kinds).map(([id, name]) => <SelectItem key={id} value={id} disabled={id !== "reply" && id !== button.type && form.buttons.some(item => item.type === id)}>{name}</SelectItem>)}</SelectContent></Select>
          <input className="wa-input" aria-label={`Button ${index + 1} text`} placeholder="Button text" required maxLength={25} value={button.text} onChange={event => setButton(index, { text: event.target.value })}/>
          {button.type !== "reply" && <input className="wa-input wa-button-value" type={button.type === "website" ? "url" : "tel"} aria-label={button.type === "website" ? "Website address" : "Phone number"} placeholder={button.type === "website" ? "https://example.com" : "98765 43210"} required value={button.value} onChange={event => setButton(index, { value: event.target.value })}/>}
          <button type="button" className="ws-open wa-square" aria-label={`Remove button ${index + 1}`} onClick={() => set({ buttons: form.buttons.filter((_, at) => at !== index) })}><X size={17} aria-hidden="true"/></button>
        </div>)}
        {form.buttons.length < 3 && <button type="button" className="ws-open wa-add" onClick={() => set({ buttons: [...form.buttons, { type: form.buttons.some(item => item.type === "website") ? "reply" : "website", text: "", value: "" }] })}><Plus size={16} aria-hidden="true"/>Add a button</button>}
      </fieldset>
      <button className="button button-primary" disabled={busy}>{busy ? "Submitting…" : "Submit for review"}</button>
      <p className="wa-note" role="alert">{error}</p>
    </form>
    <section className="ws-panel wa-preview" aria-labelledby="wa-template-preview">
      <h2 id="wa-template-preview">Preview</h2>
      <MessagePreview business={business} header={form.header} body={fillTemplate(form.body, { ...form.examples, name: "Olivia Smith" })} footer={form.category === "MARKETING" ? STOP_FOOTER : ""} buttons={form.buttons} empty="Your message shows here as you type."/>
      {form.category === "MARKETING" && <small>Every marketing message tells people how to stop. OrbitFlow removes anyone who replies STOP.</small>}
    </section>
  </div>;
}
