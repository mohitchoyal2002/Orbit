import { requireUser } from "@/app/auth";
import { siteSurface } from "@/lib/site-surface";
import Advanced from "../advanced";
import "../portal.css";
export const dynamic="force-dynamic";
export default async function Page(){await requireUser("/portal/advanced");return <Advanced navigation={(await siteSurface()).navigation}/>;}
