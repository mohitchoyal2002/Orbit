import type { Metadata } from "next";
import StudioWorkspace from "./workspace";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin dashboard — OrbitFlow", robots: { index: false, follow: false } };
export default function Studio() { return <StudioWorkspace />; }
