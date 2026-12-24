import { receiveRazorpayEvent } from "@/lib/billing";
import { endpoint, reply } from "@/lib/operations-access";

export const POST = (request: Request) => endpoint(async () => {
  await receiveRazorpayEvent(request);
  return reply({ ok: true });
});
