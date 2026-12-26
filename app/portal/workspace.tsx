import StudioWorkspace from "@/app/studio/workspace";
import { siteSurface } from "@/lib/site-surface";
import { openWorkspace, type ClientParam } from "@/lib/workspace-page";
import Portal from "./portal";
import NoActiveWorkspace from "./no-active-workspace";
import "./portal.css";

export default async function ClientWorkspace({ returnTo = "/portal", client }: { returnTo?: "/" | "/portal"; client?: ClientParam }) {
  const { surface, navigation } = await siteSurface();
  if (surface === "admin") return <StudioWorkspace returnTo="/" />;
  const { owner, workspaces, requested } = await openWorkspace(returnTo, client);
  if (!workspaces.length) {
    return <NoActiveWorkspace websiteHref={navigation.websiteHref} adminHref={owner ? navigation.studioHref : undefined} />;
  }
  return <Portal navigation={navigation} initialClient={requested} workspaces={workspaces} />;
}
