"use client";

import { useState } from "react";
import { Activity, CalendarClock, Inbox, Layers, MessageCircle, PhoneCall } from "lucide-react";
import WorkspaceNav from "@/components/workspace-nav";
import type { ActiveWorkspace } from "@/lib/operations-access";
import type { SiteNavigation } from "@/lib/site-domains";
import { OFFERS_PER_MONTH, planPeriod, plans, rupees, type Subscription } from "@/lib/subscription";

type Props = { navigation: SiteNavigation; workspace: ActiveWorkspace; owner: boolean; subscription: Subscription; preview: boolean };

const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
const details = {
  basic: { text: "Leads, website visits and WhatsApp marketing in one place.", features: [
    { name: "Enquiry inbox", text: "Leads from your website and the ones you add, in one list.", Icon: Inbox },
    { name: "Follow-ups", text: "See which follow-ups are due and which new leads still need a reply.", Icon: CalendarClock },
    { name: "AI tracking", text: "See which pages visitors open, once they allow tracking.", Icon: Activity },
    { name: "WhatsApp marketing", text: `Chat, create templates and send up to ${OFFERS_PER_MONTH.toLocaleString("en-IN")} offers a month from your own number. Meta’s message charges are separate.`, Icon: MessageCircle },
  ] },
  premium: { text: "Add AI calling to everything in Basic.", features: [
    { name: "Everything in Basic", text: "The enquiry inbox, follow-ups, AI tracking and WhatsApp marketing.", Icon: Layers },
    { name: "AI calling", text: "An AI call to leads who agreed to be called.", Icon: PhoneCall },
  ] },
};

export default function SubscriptionView({ navigation, workspace, owner, subscription, preview }: Props) {
  const [asked, setAsked] = useState(false);
  const active = subscription.status === "active";
  const locked = subscription.status === "locked";

  return <main className="op-page shell">
    <WorkspaceNav active="subscription" owner={owner} {...navigation} clientId={workspace.id} tracking={!!workspace.tracking_enabled} whatsapp={!!workspace.whatsapp_enabled} calling={!!workspace.calling_enabled} subscribed={active} locked={locked}/>
    <header className="ws-header" id="workspace-content" tabIndex={-1}>
      <div>
        <h1>{locked ? "Subscribe to open your workspace" : "Subscription"}</h1>
        <p>{locked ? `The leads and settings for ${workspace.name} are saved. They open again as soon as you subscribe.`
          : active ? `${workspace.name} has an active subscription.` : `${workspace.name} doesn’t have a subscription yet.`}</p>
      </div>
    </header>
    {preview && <p className="sub-preview">Admin preview with sample dates. Clients can’t open this view.</p>}
    <div className="sub-plans">
      {plans.map(({ id, name, price, available }) => <section key={id} className={`ws-panel sub-plan${available ? " sub-plan-open" : ""}`} aria-labelledby={`plan-${id}`}>
        <div className="sub-name"><h2 id={`plan-${id}`}>{name}</h2>{subscription.plan === id && <span className="ws-status ws-status-won">Active</span>}</div>
        <p className="sub-text">{details[id].text}</p>
        <p className="sub-price"><strong>{rupees.format(price)}</strong><span> / {planPeriod}</span></p>
        <div className="sub-action">
          {subscription.plan === id ? <p className="sub-renews">{subscription.renewsAt ? `Renews on ${day.format(subscription.renewsAt)}` : "Your current plan"}</p>
            : available ? <>
              <button type="button" className="button button-primary" onClick={() => setAsked(true)}>Subscribe to {name}</button>
              <p className="sub-note" role="status">{asked && `Online payment isn’t open yet, so nothing was charged.${locked ? "" : " Your workspace stays open as usual."}`}</p>
            </>
            : <button type="button" className="button button-outline" disabled>Coming soon</button>}
        </div>
        <ul>{details[id].features.map(({ name: feature, text, Icon }) => <li key={feature}>
          <Icon size={20} aria-hidden="true"/><div><h3>{feature}</h3><p>{text}</p></div>
        </li>)}</ul>
      </section>)}
    </div>
  </main>;
}
