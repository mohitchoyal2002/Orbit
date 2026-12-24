import type { Metadata } from "next";
import { requireUser } from "@/app/auth";
import CoachingDashboard from "./dashboard";
import "./coaching.css";
import { redirect } from "next/navigation";
import { listActiveWorkspaces } from "@/lib/operations-access";
import { siteSurface } from "@/lib/site-surface";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Coaching admissions — OrbitFlow",robots:{index:false,follow:false}};
export default async function Page(){const user=await requireUser("/coaching");const { navigation } = await siteSurface(),workspaces=await listActiveWorkspaces(user);if(workspaces.length&&workspaces.every(w=>w.locked))redirect(`/subscription?client=${workspaces[0].id}`);return <CoachingDashboard navigation={navigation} workspaces={workspaces}/>;}
