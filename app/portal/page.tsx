import type { Metadata } from "next";
import type { ClientParam } from "@/lib/workspace-page";
import ClientWorkspace from "./workspace";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Client workspace — OrbitFlow",robots:{index:false,follow:false}};
export default async function Page({searchParams}:{searchParams:Promise<{client?:ClientParam}>}) {
  return <ClientWorkspace client={(await searchParams).client} />;
}
