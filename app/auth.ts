/// <reference types="vite/client" />
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getChatGPTUser } from "./chatgpt-auth";
import { googleUser } from "@/lib/google-auth";
import { signInPath } from "@/lib/auth-paths";
import { runtimeConfig } from "@/db/connection";
import { SITE_HOST_HEADER } from "@/lib/site-domains";
export { signInPath } from "@/lib/auth-paths";
export async function getUser() {
  const requestHeaders = await headers();
  const session = await googleUser(requestHeaders);
  // A local dev server has no Sites login proxy to authenticate platform headers.
  if (session || import.meta.env?.DEV === true) return session;
  return getChatGPTUser();
}
export async function requireUser(returnTo:string) {
  const user=await getUser();if(user?.id){
    if((await headers()).get(SITE_HOST_HEADER)==="admin.orbitflow.work"&&user.email?.toLowerCase()!==runtimeConfig().ORBIT_ADMIN_EMAIL?.toLowerCase())redirect("https://app.orbitflow.work/");
    return user;
  }redirect(signInPath(returnTo));
}
