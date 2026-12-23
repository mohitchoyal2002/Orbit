import { endpoint } from "@/lib/operations-access";
import { receiveWebhook, verifyWebhook } from "@/lib/whatsapp-webhook";

export const GET = (request: Request) => endpoint(() => verifyWebhook(request));
export const POST = (request: Request) => endpoint(() => receiveWebhook(request));
