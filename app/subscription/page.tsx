import type { Metadata } from "next";
import NoActiveWorkspace from "@/app/portal/no-active-workspace";
import { readSubscription } from "@/lib/billing";
import { clientAccess } from "@/lib/operations-access";
import { siteSurface } from "@/lib/site-surface";
import { currencies, noSubscription, plans, type Currency, type Subscription } from "@/lib/subscription";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import SubscriptionView from "./view";
import "./subscription.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Subscription — OrbitFlow", robots: { index: false, follow: false } };

const samples: Record<string, Partial<Subscription>> = {
  locked: {}, active: { open: true, canCancel: true }, pending: { open: true, canCancel: true }, paused: { open: true, canCancel: true }, ending: { open: true }, failed: {},
};
function sampleState(preview: string, currency: Currency): Subscription {
  if (preview === "locked") return { ...noSubscription, currency };
  const now = Date.now(), month = 30 * 86400000;
  const payments = [0, 1].map(back => ({ id: `sample-${back}`, paidAt: now - back * month, currency, amount: plans[0].prices[currency], refunded: 0, from: now - back * month, to: now + (1 - back) * month }));
  return { ...noSubscription, state: preview, plan: "basic", currency, method: currency === "INR" ? "upi" : "card", paidUntil: now + month, payments, ...samples[preview] } as Subscription;
}

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: ClientParam; preview?: string; currency?: string }> }) {
  const { client, preview = "", currency } = await searchParams;
  const { owner, workspace } = await openWorkspace("/subscription", client);
  const { navigation } = await siteSurface();
  if (!workspace) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined}/>;
  }
  // Only the studio owner can look at a state or a currency the workspace is not in.
  if (owner && Object.hasOwn(samples, preview)) {
    const sample = sampleState(preview, currencies.find(item => item === currency) ?? "INR");
    return <SubscriptionView navigation={navigation} workspace={workspace} owner={owner} subscription={sample} locked={!sample.open} preview/>;
  }
  const subscription = await readSubscription(workspace.id, await clientAccess(workspace.id, "read", true));
  return <SubscriptionView navigation={navigation} workspace={workspace} owner={owner} subscription={subscription} locked={!!workspace.locked && !subscription.open}/>;
}
