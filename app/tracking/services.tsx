"use client";

import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_SERVICES, type WidgetCourse } from "@/lib/widget-shared";

// A row without an ID is new. It gets one when the form is saved, and then keeps it, so renaming a service does not split its report.
export type ServiceRow = { key: string; id: string; label: string };
export const serviceRows = (services: WidgetCourse[]): ServiceRow[] => services.map(service => ({ key: service.id, ...service }));

export function savedServices(rows: ServiceRow[]): WidgetCourse[] {
  const used = new Set(rows.map(row => row.id));
  return rows.map(row => {
    if (row.id) return { id: row.id, label: row.label };
    const base = row.label.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/\d{6,}/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+/, "").replace(/^(.{0,48})(-.*)?$/, "$1").slice(0, 48).replace(/-+$/, "") || "service";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { id, label: row.label };
  });
}

export default function ServicesField({ rows, onChange }: { rows: ServiceRow[]; onChange: (rows: ServiceRow[]) => void }) {
  return <fieldset>
    <legend>What can visitors ask about?</legend>
    <p className="wt-footnote">Visitors pick one of these in the form. Write them the way customers say them.</p>
    {rows.map((row, i) => <div className="wt-service" key={row.key}>
      <Input aria-label={`Service ${i + 1}`} value={row.label} required minLength={2} maxLength={80} placeholder="For example: Kitchen renovation"
        onChange={event => onChange(rows.map(item => item === row ? { ...row, label: event.target.value } : item))}/>
      <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${row.label || `service ${i + 1}`}`} disabled={rows.length === 1} onClick={() => onChange(rows.filter(item => item !== row))}><X size={17}/></Button>
    </div>)}
    {rows.length < MAX_SERVICES && <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { key: crypto.randomUUID(), id: "", label: "" }])}><Plus size={15}/>Add a service</Button>}
  </fieldset>;
}
