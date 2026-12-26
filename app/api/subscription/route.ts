import { z } from "zod";
import { cancelSubscription, confirmSubscription, readSubscription, startSubscription } from "@/lib/billing";
import { currencies } from "@/lib/subscription";
import { body, clientAccess, endpoint, reply } from "@/lib/operations-access";

const client = z.string().uuid();
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), client, plan: z.enum(["basic", "premium"]), currency: z.enum(currencies).default("INR") }).strict(),
  z.object({
    action: z.literal("confirm"), client, subscriptionId: z.string().regex(/^sub_[A-Za-z0-9]{1,40}$/),
    paymentId: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/), signature: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
  z.object({ action: z.literal("cancel"), client }).strict(),
]);

// A locked workspace still has to reach these.
export const GET = (request: Request) => endpoint(async () => {
  const id = new URL(request.url).searchParams.get("client") ?? "";
  return reply({ subscription: await readSubscription(id, await clientAccess(id, "read", true)) });
});

export const POST = (request: Request) => endpoint(async () => {
  const data = await body(request, actions, 2000), access = await clientAccess(data.client, "operate", true);
  if (data.action === "start") return reply({ checkout: { ...await startSubscription(data.client, data.plan, data.currency, access.user.id), email: access.user.email } });
  if (data.action === "confirm") await confirmSubscription(data.client, data);
  else await cancelSubscription(data.client, access);
  return reply({ subscription: await readSubscription(data.client, access) });
});
