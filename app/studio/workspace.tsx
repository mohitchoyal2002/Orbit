import { requireUser } from "@/app/auth";
import { isStudioOwner } from "@/lib/admin";
import { siteSurface } from "@/lib/site-surface";
import AdminDashboard from "./dashboard";
import { SITE_ORIGINS } from "@/lib/site-domains";
import "./admin.css";

export default async function StudioWorkspace({ returnTo = "/studio" }: { returnTo?: string }) {
  await requireUser(returnTo);
  const { navigation, surface } = await siteSurface();
  if (!await isStudioOwner()) return <main className="legal-page shell"><h1>A private workspace.</h1><p>This dashboard is available only to the studio owner.</p><a className="button button-outline" href={navigation.portalHref}>Client dashboard</a><a className="button button-outline" href={navigation.websiteHref}>View website</a></main>;
  return <AdminDashboard navigation={navigation} clientHref={surface === "marketing" ? "/portal" : SITE_ORIGINS.client + "/"} />;
}
