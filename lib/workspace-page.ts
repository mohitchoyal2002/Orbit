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
  if (client !== undefined && !match && workspaces.length) redirect(`${path}?client=${workspaces[0].id}`);
  return { owner: isStudioOwnerEmail(user.email), workspaces, workspace: match ?? workspaces[0], requested: match?.id ?? "" };
}
