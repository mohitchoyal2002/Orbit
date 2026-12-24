import { subscriptionInvoice } from "@/lib/billing";
import { clientAccess, endpoint, HttpError } from "@/lib/operations-access";

// Invoices stay available after a workspace is locked.
export const GET = (request: Request) => endpoint(async () => {
  const params = new URL(request.url).searchParams, client = params.get("client") ?? "", payment = params.get("payment") ?? "";
  await clientAccess(client, "read", true);
  if (!/^pay_[A-Za-z0-9]{1,40}$/.test(payment)) throw new HttpError(400, "Choose an invoice.");
  const { name, file } = await subscriptionInvoice(client, payment);
  return new Response(file, { headers: {
    "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff",
  } });
});
