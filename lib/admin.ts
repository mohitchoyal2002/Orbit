import { getUser } from "@/app/auth";
import { runtimeConfig } from "@/db/connection";

export function isStudioOwnerEmail(email?: string | null) {
  const owner = runtimeConfig().ORBIT_ADMIN_EMAIL?.trim().toLowerCase();
  return Boolean(owner && email?.trim().toLowerCase() === owner);
}

export async function isStudioOwner() {
  return isStudioOwnerEmail((await getUser())?.email);
}
