"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, CalendarClock, Download, Inbox, Layers, MessageCircle, PhoneCall } from "lucide-react";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WorkspaceDialog from "@/components/workspace-dialog";
import WorkspaceNav from "@/components/workspace-nav";
import type { ActiveWorkspace } from "@/lib/operations-access";
import type { SiteNavigation } from "@/lib/site-domains";
import { AUTOPAY_RETRIES, currencyNames, money, OFFERS_PER_MONTH, planPeriod, plans, type PlanId, type Subscription } from "@/lib/subscription";
import { pay, type Checkout } from "./checkout";

type Props = { navigation: SiteNavigation; workspace: ActiveWorkspace; owner: boolean; subscription: Subscription; locked: boolean; preview?: boolean };
type Reply = { error?: string; checkout?: Checkout; subscription?: Subscription };

const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
const shortDay = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
const RECENT = 12;
const details = {
  basic: { text: "Leads, website visits and WhatsApp marketing in one place.", features: [
    { name: "Enquiry inbox", text: "Leads from your website and the ones you add, in one list.", Icon: Inbox },
    { name: "Follow-ups", text: "See which follow-ups are due and which new leads still need a reply.", Icon: CalendarClock },
    { name: "AI tracking", text: "See which pages visitors open, once they allow tracking.", Icon: Activity },
    { name: "WhatsApp marketing", text: `Chat, create templates and send up to ${OFFERS_PER_MONTH.toLocaleString("en")} offers a month from your own number. Meta’s message charges are separate.`, Icon: MessageCircle },
  ] },
  premium: { text: "Add AI calling to everything in Basic.", features: [
    { name: "Everything in Basic", text: "The enquiry inbox, follow-ups, AI tracking and WhatsApp marketing.", Icon: Layers },
    { name: "AI calling", text: "An AI call to leads who agreed to be called.", Icon: PhoneCall },
  ] },
};

const badges = { active: "Active", pending: "Payment failed", paused: "Paused", ending: "Cancelled", failed: "Cancelled", none: "" };
const autopay = { active: "On", pending: "Trying again daily", paused: "Paused", ending: "Off", failed: "Off", none: "Off" };

async function send(payload: Record<string, unknown>) {
  const response = await fetch("/api/subscription", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(40000),
  }).catch(() => { throw new Error("No answer from OrbitFlow. Check your connection and refresh this page."); });
  const reply = await response.json().catch(() => ({})) as Reply;
  if (!response.ok) throw new Error(reply.error || "Something went wrong. Refresh this page and try again.");
  return reply;
}

export default function SubscriptionView({ navigation, workspace, owner, subscription, locked, preview = false }: Props) {
  const [busy, setBusy] = useState<"" | "opening" | "paying" | "confirming" | "cancelling">("");
  const [note, setNote] = useState(""), [cancelling, setCancelling] = useState(false), [all, setAll] = useState(false);
  const working = useRef(false), router = useRouter();
  const { state, plan, currency, payable, method, paidUntil, open, canCancel, payments } = subscription;
  const current = plans.find(item => item.id === plan), managed = !!current && state !== "failed", settling = state === "active" && !paidUntil;
  const until = paidUntil ? day.format(paidUntil) : "", autopayName = method === "upi" ? "UPI Autopay" : method === "card" ? "Automatic card payment" : "Automatic payment";
  const site = navigation.websiteHref.replace(/\/$/, "");
  const price = current ? money(current.prices[currency], currency) : "";
  const retries = `again once a day, up to ${AUTOPAY_RETRIES} times, and then the subscription is cancelled.`;

  // Razorpay needs up to a minute to send the renewal date and the invoice.
  useEffect(() => {
    if (!settling || preview) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      if (++tries > 8) return window.clearInterval(timer);
      if (!document.hidden && !working.current) router.refresh();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [settling, preview, router]);

  // The page reloads after a change, so the menu and every tab follow the new state.
  async function run(first: typeof busy, work: () => Promise<boolean>) {
    if (working.current || preview) return;
    working.current = true;
    setBusy(first);
    setNote("");
    try {
      if (await work()) return window.location.reload();
    } catch (error) { setNote(error instanceof Error ? error.message : "Something went wrong. Refresh this page and try again."); }
    working.current = false;
    setBusy("");
  }

  const subscribe = (id: PlanId, name: string) => run("opening", async () => {
    const { checkout } = await send({ action: "start", client: workspace.id, plan: id, currency });
    setBusy("paying");
    const proof = await pay(checkout!, name);
    if (!proof) {
      setNote("The payment window was closed before the payment finished. If money was deducted, refresh this page in a minute.");
      return false;
    }
    setBusy("confirming");
    await send({ action: "confirm", client: workspace.id, subscriptionId: proof.razorpay_subscription_id, paymentId: proof.razorpay_payment_id, signature: proof.razorpay_signature });
    return true;
  });

  const cancel = () => run("cancelling", async () => {
    try { await send({ action: "cancel", client: workspace.id }); } catch (error) { setCancelling(false); throw error; }
    return true;
  });

  const summary = {
    active: `${workspace.name} has an active subscription.`,
    pending: `The last payment didn’t go through. ${method === "card" ? `Your card is tried ${retries} Check that it is valid and has ${price} available, or change it from the link in Razorpay’s email.`
      : `${autopayName} tries ${retries} Keep ${price} in the bank account${method === "upi" ? " linked to your UPI app" : ""}.`}`,
    paused: method === "upi" ? `Autopay is paused in your UPI app. Resume it there to keep the subscription${until ? ` after ${until}` : ""}.`
      : `Automatic payment is paused, so nothing is charged. Contact OrbitFlow to keep the subscription${until ? ` after ${until}` : ""}.`,
    ending: `Your subscription is cancelled and nothing more will be charged. The workspace stays open until ${until}, and you can subscribe again after that.`,
    failed: `The subscription was cancelled because the monthly payment and all ${AUTOPAY_RETRIES} retries failed. Your leads and settings are saved. Subscribe again to continue.`,
    none: `${workspace.name} doesn’t have a subscription yet.`,
  }[state];

  const invoices = payments.length > 0 && <section className="ws-panel sub-invoices" aria-labelledby="invoices">
    <h2 id="invoices">Invoices</h2>
    <ul>{(all ? payments : payments.slice(0, RECENT)).map(({ id, paidAt, currency: paidIn, amount, refunded, from, to }) => <li key={id}>
      <div><strong>{day.format(paidAt)}</strong>{from && to && <small>{shortDay.format(from)} to {shortDay.format(to)}</small>}</div>
      <div className="sub-amount">{money(amount, paidIn)}{refunded > 0 && <small>{money(refunded, paidIn)} refunded</small>}</div>
      {preview ? <button type="button" className="sub-pdf" disabled><Download size={17} aria-hidden="true"/>PDF</button>
        : <a className="sub-pdf" href={`/api/subscription/invoice?client=${workspace.id}&payment=${id}`} download aria-label={`Download the invoice of ${day.format(paidAt)} as PDF`}><Download size={17} aria-hidden="true"/>PDF</a>}
    </li>)}</ul>
    {!all && payments.length > RECENT && <button type="button" className="sub-more" onClick={() => setAll(true)}>Show all {payments.length} invoices</button>}
  </section>;

  return <main className="op-page shell">
    <WorkspaceNav active="subscription" owner={owner} {...navigation} clientId={workspace.id} brand={workspace} tracking={!!workspace.tracking_enabled} whatsapp={!!workspace.whatsapp_enabled} calling={!!workspace.calling_enabled} subscribed={open} locked={locked}/>
    <header className="ws-header" id="workspace-content" tabIndex={-1}>
      <div>
        <h1>{locked ? "Subscribe to open your workspace" : managed ? "Manage subscription" : "Subscription"}</h1>
        <p>{locked && state === "none" ? `The leads and settings for ${workspace.name} are saved. They open again as soon as you subscribe.` : summary}</p>
      </div>
    </header>
    {preview && <p className="sub-preview">Admin preview with sample dates. Clients can’t open this view, and its buttons do nothing.</p>}
    {managed && <section className="ws-panel sub-manage" aria-labelledby="current-plan">
      <div className="sub-name"><h2 id="current-plan">{current.name}</h2><span className={`ws-status ws-status-${state === "active" ? "won" : "new"}`}>{badges[state]}</span></div>
      <dl>
        <div><dt>Price</dt><dd>{price} / {planPeriod}</dd></div>
        <div><dt>{state === "active" ? "Next payment" : state === "pending" ? "Payment was due" : "Paid until"}</dt><dd>{until || "Shows here in a minute"}</dd></div>
        <div><dt>{autopayName}</dt><dd>{autopay[state]}</dd></div>
      </dl>
      {canCancel && <button type="button" className="sub-cancel" disabled={!!busy} onClick={() => setCancelling(true)}>Cancel subscription</button>}
      <p className="sub-note" role="status">{note}</p>
    </section>}
    {managed && invoices}
    <div className="sub-plans">
      {plans.map(({ id, name, prices, available }) =>
        <section key={id} className={`ws-panel sub-plan${available ? " sub-plan-open" : ""}`} aria-labelledby={`plan-${id}`}>
          <div className="sub-name"><h2 id={`plan-${id}`}>{name}</h2>{plan === id && !managed && <span className="ws-status ws-status-new">{badges[state]}</span>}</div>
          <p className="sub-text">{details[id].text}</p>
          <p className="sub-price"><strong>{money(prices[currency], currency)}</strong><span> / {planPeriod}</span></p>
          <div className="sub-action">
            {managed && plan === id ? <button type="button" className="button button-outline" disabled>Your plan</button>
              : !available ? <button type="button" className="button button-outline" disabled>Coming soon</button> : !payable && !open ? <>
                <button type="button" className="button button-outline" disabled>Payment opens soon</button>
                <p className="sub-terms">Card payment in {currencyNames[currency]} isn’t open yet. Contact OrbitFlow to start before then.</p>
              </> : <>
                <button type="button" className="button button-primary" disabled={!!busy || open} onClick={() => void subscribe(id, name)}>
                  {busy === "opening" ? "Opening payment…" : busy === "paying" ? "Waiting for payment…" : busy === "confirming" ? "Payment received. Opening your workspace…" : `Subscribe to ${name}`}
                </button>
                <p className="sub-terms">{money(prices[currency], currency)} {currency === "INR" ? "by UPI or card now. The same UPI app or card" : `by card now, charged in ${currencyNames[currency]}. The card`} then pays it every month on its own, until you cancel. By subscribing, you agree to the <a href={`${site}/terms`} target="_blank" rel="noopener">terms</a> and the <a href={`${site}/refunds`} target="_blank" rel="noopener">refund policy</a>.</p>
                <p className="sub-note" role="status">{note}</p>
              </>}
          </div>
          <ul>{details[id].features.map(({ name: feature, text, Icon }) => <li key={feature}>
            <Icon size={20} aria-hidden="true"/><div><h3>{feature}</h3><p>{text}</p></div>
          </li>)}</ul>
        </section>)}
    </div>
    {!managed && invoices}
    <WorkspaceDialog open={cancelling} onOpenChange={value => { if (!busy) setCancelling(value); }} className="op-dialog sub-dialog">
      <DialogHeader>
        <DialogTitle>Cancel the subscription?</DialogTitle>
        <DialogDescription>{autopayName} stops now and nothing more is charged. {until && open ? `The workspace stays open until ${until}. ` : ""}Your leads and settings stay saved.</DialogDescription>
      </DialogHeader>
      <div className="sub-dialog-actions">
        <button type="button" className="button button-outline" disabled={!!busy} onClick={() => setCancelling(false)}>Keep it</button>
        <button type="button" className="button button-primary" disabled={!!busy} onClick={() => void cancel()}>{busy === "cancelling" ? "Cancelling…" : "Cancel subscription"}</button>
      </div>
    </WorkspaceDialog>
  </main>;
}
