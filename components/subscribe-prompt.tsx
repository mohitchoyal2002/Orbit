"use client";

import { useEffect, useState } from "react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import { money, planPeriod, plans, type Currency } from "@/lib/subscription";

const KEY = "orbit-subscribe-prompt";
const today = () => new Date().toLocaleDateString("en-CA");

// Shows once a day in this browser. The day is saved when it opens, so a reload does not repeat it.
export default function SubscribePrompt({ href, currency = "INR" }: { href: string; currency?: Currency }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      window.clearInterval(timer);
      // Never interrupt someone who has already started working.
      if (document.querySelector("[role=dialog],[role=alertdialog],[role=listbox]") || document.activeElement?.matches("input,textarea,select")) return;
      try {
        if (localStorage.getItem(KEY) === today()) return;
        localStorage.setItem(KEY, today());
      } catch { return; }
      setOpen(true);
    }, 1500);
    return () => window.clearInterval(timer);
  }, []);

  // Focus starts on the dialog itself: it opened by itself, so no button should look chosen.
  return <WorkspaceDialog open={open} onOpenChange={setOpen} className="op-dialog sub-prompt"
    onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}>
    <div className="sub-prompt-art" aria-hidden="true"/>
    <DialogHeader>
      <DialogTitle>Subscribe to OrbitFlow</DialogTitle>
      <DialogDescription>Get leads, website visits and WhatsApp marketing in one place with Basic. AI Premium is coming soon.</DialogDescription>
    </DialogHeader>
    <ul className="sub-prompt-plans">{plans.map(({ id, name, prices, available }) => <li key={id}>
      <span>{name}{!available && <small>Coming soon</small>}</span><span><strong>{money(prices[currency], currency)}</strong> / {planPeriod}</span>
    </li>)}</ul>
    <div className="sub-prompt-actions">
      <a className="button button-primary" href={href}>See plans</a>
      <button type="button" className="button button-outline" onClick={() => setOpen(false)}>Not now</button>
    </div>
  </WorkspaceDialog>;
}
