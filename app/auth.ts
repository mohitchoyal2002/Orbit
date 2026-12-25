import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { googleUser } from "@/lib/google-auth";
import { signInPath } from "@/lib/auth-paths";
import { isStudioOwnerEmail } from "@/lib/admin";
import { SITE_HOST_HEADER } from "@/lib/site-domains";
export { signInPath } from "@/lib/auth-paths";
export async function getUser() {
  return googleUser(await headers());
}
export async function requireUser(returnTo:string) {
  const user=await getUser();if(user?.id){
    if((await headers()).get(SITE_HOST_HEADER)==="admin.orbitflow.work"&&!isStudioOwnerEmail(user.email))redirect("https://app.orbitflow.work/");
    return user;
  }redirect(signInPath(returnTo));
}
