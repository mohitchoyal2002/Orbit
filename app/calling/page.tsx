import type { Metadata } from "next";
import NoActiveWorkspace from "@/app/portal/no-active-workspace";
import { siteSurface } from "@/lib/site-surface";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import CallingDashboard from "./dashboard";
import "../portal/portal.css";
import "./calling.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"AI calling — OrbitFlow",robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{client?:ClientParam}>}) {
  const {owner,workspaces,requested}=await openWorkspace("/calling",(await searchParams).client);
  const {navigation}=await siteSurface();
  if (!workspaces.length) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined} />;
  }
  return <CallingDashboard navigation={navigation} initialClient={requested} workspaces={workspaces} />;
}
