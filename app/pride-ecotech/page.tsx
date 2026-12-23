import type { Metadata } from "next";
import { ensurePrideWorkspace } from "@/lib/pride";
import PrideSite from "./site";
import "./solar.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Pride Ecotech — Solar, made practical.",description:"Explore solar for your home or business in Indore. Tell Pride Ecotech about your site and request a solar consultation.",alternates:{canonical:"https://www.orbitflow.work/pride-ecotech"},openGraph:{title:"Pride Ecotech — Solar, made practical.",description:"Solar enquiries for homes, businesses and equipment partners in Indore.",images:[]},icons:{icon:"/pride/favicon.svg"}};
export default async function Page(){await ensurePrideWorkspace();return <PrideSite/>;}
