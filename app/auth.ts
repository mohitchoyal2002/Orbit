/// <reference types="vite/client" />
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getChatGPTUser } from "./chatgpt-auth";
import { googleUser } from "@/lib/google-auth";
import { signInPath } from "@/lib/auth-paths";
export { signInPath } from "@/lib/auth-paths";
export async function getUser() {
  const requestHeaders = await headers();
  const session = await googleUser(requestHeaders);
  // A local dev server has no Sites login proxy to authenticate platform headers.
  if (session || import.meta.env?.DEV === true) return session;
  return getChatGPTUser();
}
export async function requireUser(returnTo:string) {
  const user=await getUser();if(user?.id)return user;redirect(signInPath(returnTo));
}
