import type { Metadata } from "next";
import NoActiveWorkspace from "@/app/portal/no-active-workspace";
import { siteSurface } from "@/lib/site-surface";
import { currentSubscription } from "@/lib/subscription";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import SubscriptionView from "./view";
import "./subscription.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Subscription — OrbitFlow", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: ClientParam; preview?: string }> }) {
  const { client, preview } = await searchParams;
  const { owner, workspace } = await openWorkspace("/subscription", client);
  const { navigation } = await siteSurface();
  if (!workspace) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined}/>;
  }
  // Only the studio owner can look at the states that need billing.
  const shown = owner && (preview === "locked" || preview === "active") ? preview : undefined;
  return <SubscriptionView navigation={navigation} workspace={workspace} owner={owner} subscription={currentSubscription(shown)} preview={!!shown}/>;
}
