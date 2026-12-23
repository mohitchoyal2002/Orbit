"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { blankName, fillTemplate, languageName, templateVariables, type WhatsAppTemplate } from "@/lib/whatsapp-shared";

export type Draft = { template: string; values: Record<string, string> };
export const emptyDraft: Draft = { template: "", values: {} };

const blanks = (template?: WhatsAppTemplate) => template ? templateVariables(template.body).filter(name => name !== "name") : [];
export const draftReady = (draft: Draft, template?: WhatsAppTemplate) => !!template && blanks(template).every(name => draft.values[name]?.trim());
export const draftText = (draft: Draft, template: WhatsAppTemplate | undefined, person: string) =>
  template ? fillTemplate(template.body, { ...draft.values, name: person }).replaceAll("{name}", person) : "";

export default function TemplateFields({ id, templates, draft, onChange }: { id: string; templates: WhatsAppTemplate[]; draft: Draft; onChange: (draft: Draft) => void }) {
  const template = templates.find(item => item.id === draft.template), names = blanks(template);
  return <>
    <div className="wa-field">
      <span id={`${id}-template`}>Template</span>
      <Select value={draft.template} onValueChange={value => onChange({ template: value, values: {} })}>
        <SelectTrigger aria-labelledby={`${id}-template`}><SelectValue placeholder="Choose an approved template"/></SelectTrigger>
        <SelectContent>{templates.map(item => <SelectItem key={item.id} value={item.id}>{item.title}{item.language.startsWith("en") ? "" : ` (${languageName(item.language)})`}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {names.length > 0 && <fieldset className="wa-blanks"><legend>Fill in the blanks</legend>
      {names.map(name => <div className="wa-field" key={name}><label htmlFor={`${id}-${name}`}>{blankName(name)}</label>
        <input id={`${id}-${name}`} className="wa-input" maxLength={200} value={draft.values[name] ?? ""} onChange={event => onChange({ ...draft, values: { ...draft.values, [name]: event.target.value } })}/></div>)}
      <small>Type {"{name}"} where you want the contact’s name.</small>
    </fieldset>}
  </>;
}
