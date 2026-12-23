import type { Metadata } from "next";
import NoActiveWorkspace from "@/app/portal/no-active-workspace";
import { siteSurface } from "@/lib/site-surface";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import TrackingDashboard from "./dashboard";
import "./tracking.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Website tracking — OrbitFlow",robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{client?:ClientParam}>}) {
  const {owner,workspaces,requested}=await openWorkspace("/tracking",(await searchParams).client);
  const {navigation}=await siteSurface();
  if (!workspaces.length) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined} />;
  }
  return <TrackingDashboard navigation={navigation} initialClient={requested} workspaces={workspaces} />;
}
