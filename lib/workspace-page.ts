import { redirect } from "next/navigation";
import { requireUser } from "@/app/auth";
import { isStudioOwnerEmail } from "@/lib/admin";
import { listActiveWorkspaces } from "@/lib/operations-access";

export type ClientParam = string | string[] | undefined;

// Every client page starts here. The ID in the address is only a request: the signed-in user decides
// which workspaces exist, and any other ID is replaced with the user's own workspace.
export async function openWorkspace(path: string, client: ClientParam) {
  const requested = typeof client === "string" && /^[a-f0-9-]{36}$/.test(client) ? client : "";
  const user = await requireUser(requested ? `${path}?client=${requested}` : path);
  const workspaces = await listActiveWorkspaces(user);
  const match = workspaces.find(item => item.id === requested);
  // Someone with several workspaces starts in one that is open.
  const workspace = match ?? workspaces.find(item => !item.locked) ?? workspaces[0];
  if (client !== undefined && !match && workspace) redirect(`${path}?client=${workspace.id}`);
  if (workspace?.locked && path !== "/subscription") redirect(`/subscription?client=${workspace.id}`);
  return { owner: isStudioOwnerEmail(user.email), user, workspaces, workspace, requested: match?.id ?? (workspaces.some(item => item.locked) ? workspace.id : "") };
}
