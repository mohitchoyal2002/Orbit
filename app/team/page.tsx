import type { Metadata } from "next";
import { requireUser } from "@/app/auth";
import { siteSurface } from "@/lib/site-surface";
import Team from "./team";
import "../portal/portal.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Workspace team — OrbitFlow",robots:{index:false,follow:false}};
export default async function Page(){await requireUser("/team");return <Team navigation={(await siteSurface()).navigation}/>;}
