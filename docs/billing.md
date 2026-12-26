# Subscriptions and UPI Autopay

Clients pay the plan price every month through Razorpay Subscriptions. The first payment also approves UPI Autopay, so later months are charged without the client doing anything.

## What a client can do

On `/subscription` (**Manage subscription** in the menu once subscribed):

- Subscribe to Basic. Checkout shows only UPI.
- See the next payment date and whether Autopay is on.
- Download an invoice PDF for every paid month. Invoices stay available after a cancellation or a lock.
- Cancel. Autopay ends in Razorpay at once and the workspace stays open until the paid month ends. A workspace admin, the studio owner or the person who subscribed can cancel.

## When a monthly payment fails

1. Razorpay tries again once a day, on the next three days. The page shows "Payment failed" and the workspace stays open.
2. If all three retries fail, Razorpay marks the subscription `halted`. OrbitFlow then cancels it, so nothing can be charged later.
3. The client can subscribe again. Leads and settings stay saved.

The number of retries cannot be raised. NPCI allows one attempt and three retries for a UPI Autopay payment, and [Razorpay follows the same limit](https://razorpay.com/docs/payments/subscriptions/payment-retries/).

## How it works

- `lib/billing.ts` talks to Razorpay. `lib/subscription.ts` holds plans and prices, `lib/subscription-access.ts` decides who is open or locked, and `lib/invoice-pdf.ts` writes the PDF.
- The monthly Razorpay plan is found by price and `notes.orbit_plan`, or created. A subscription runs for up to 120 months.
- A webhook only says which subscription changed. The state is always read again from Razorpay, so repeated, late or reordered events are safe. The subscription page also reads it again when the saved state may be old.
- A signed Checkout answer opens the workspace at once. Razorpay can need another minute to send the renewal date and invoice.
- The first payment turns on AI tracking and WhatsApp for the workspace. The admin can turn them off afterwards.
- Test and live payments are stored separately (`live`). Test payments stop counting when live keys are set.
- Revenue on the admin dashboard is what clients paid minus refunds. Make refunds in the Razorpay dashboard.

## The lock

A client cannot open the workspace without a subscription. The lock starts as soon as the Razorpay keys are set, because before that nobody could pay. The studio owner can turn it off and on with **Subscription lock** on the admin dashboard, for example while Razorpay is down. The choice is stored in `platform_settings`; without a row the lock is on.

- A locked client sees only the subscription page. Workspace APIs answer 402.
- The studio owner can open and use every workspace without a subscription, and does not get the daily prompt. Demo workspaces are never locked.
- New leads, CRM sync and email alerts continue. Automatic AI calls and WhatsApp campaigns wait until the client subscribes. A reply or call that the owner starts goes out at once.
- Someone with several workspaces starts in one that is open.

## Going live

1. Publish with migration `0014_subscriptions`.
2. In the Razorpay dashboard, in live mode, add a webhook for `https://www.orbitflow.work/api/subscription/webhook`. Choose a long random secret and select every `subscription.*` event and `refund.processed`.
3. Set `ORBIT_RAZORPAY_KEY_ID`, `ORBIT_RAZORPAY_KEY_SECRET` and `ORBIT_RAZORPAY_WEBHOOK_SECRET` as secrets of the live Worker. With live keys, payment stays closed until the webhook secret (16 or more characters) is set.
4. Subscribe once with a real UPI app, download the invoice, then cancel and refund it.

Every existing client without a subscription is locked out from step 3. Tell them first, or turn **Subscription lock** off on the admin dashboard until step 4 is done.

Steps 1 to 3 were done on 26 December 2026 on Cloudflare, where the keys are Worker secrets.

Not checked yet: a real webhook delivery, a failed renewal in Razorpay's own test mode, and any live payment. To test a failure, open an active test subscription in the Razorpay dashboard and use **Charge this now** as a failure four times.

## Not included

- The invoice shows only "OrbitFlow" as the seller. It has no business address, GSTIN or tax split until the owner provides them.
- Changing between plans, because AI Premium is not open yet.

The studio owner can look at every state with `/subscription?preview=` and `locked`, `active`, `pending`, `paused`, `ending` or `failed`. `tests/billing.test.mjs` runs against a fake Razorpay.
