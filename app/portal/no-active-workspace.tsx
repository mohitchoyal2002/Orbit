import { LockKeyhole, LogOut } from "lucide-react";
import OrbitBrand from "@/components/orbit-brand";
import ContactSupport from "./contact-support";
import "./no-active-workspace.css";

export default function NoActiveWorkspace({ websiteHref, adminHref }: { websiteHref: string; adminHref?: string }) {
  return <main className="workspace-access">
    <header>
      <OrbitBrand href={websiteHref} />
      <a href="/logout"><LogOut size={17} aria-hidden="true"/>Sign out</a>
    </header>
    <section aria-labelledby="no-workspace-heading">
      <span className="workspace-access-icon"><LockKeyhole size={24} aria-hidden="true"/></span>
      <h1 id="no-workspace-heading">You don’t have an active workspace</h1>
      <p>Contact our team to get onboarded. If you’ve already been onboarded and can’t access your workspace, we’ll help you get back in.</p>
      <ContactSupport />
      {adminHref && <div className="workspace-access-actions"><a className="button button-outline" href={adminHref}>Open Admin Dashboard</a></div>}
    </section>
  </main>;
}
