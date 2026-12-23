import type { Metadata } from "next";
import { redirect } from "next/navigation";
import NoActiveWorkspace from "@/app/portal/no-active-workspace";
import { siteSurface } from "@/lib/site-surface";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import WhatsAppWorkspace from "./workspace";
import "../portal/portal.css";
import "./whatsapp.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "WhatsApp — OrbitFlow", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ client?: ClientParam }> }) {
  const { client } = await searchParams;
  const { owner, workspace } = await openWorkspace("/whatsapp", client);
  const { navigation } = await siteSurface();
  if (!workspace) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined}/>;
  }
  if (!workspace.whatsapp_enabled) redirect(`${navigation.portalHref}?client=${workspace.id}`);
  return <WhatsAppWorkspace navigation={navigation} workspace={workspace} owner={owner}/>;
}
