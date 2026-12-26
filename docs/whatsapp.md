# WhatsApp for client workspaces

A client connects their own WhatsApp Business number on `/whatsapp`, then chats, creates templates and sends campaigns there. Messages go from the client's number, and Meta bills the client directly. Facts about Meta below were checked against its documentation in December 2026.

This is separate from the single follow-up template in `docs/CLIENT-OPERATIONS.md` and the admissions assistant in `docs/COACHING-DEMO.md`. Those keep their own settings.

## What still needs a real Meta app

Nothing has been sent through Meta yet. Connecting stays closed until all five settings below exist, and the admin **WhatsApp** tab lists the missing ones.

1. Create one Meta app for OrbitFlow with the WhatsApp product, and complete business verification.
2. Become a [Tech Provider](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers). App Review must grant advanced access to `whatsapp_business_management` and `whatsapp_business_messaging` before other businesses can connect.
3. Open **Facebook Login for Business > Settings > Client OAuth settings**. Turn on Client OAuth, Web OAuth, Enforce HTTPS, Embedded Browser OAuth, Strict Mode and Login with the JavaScript SDK. Add `https://app.orbitflow.work` to **Allowed domains** and `https://app.orbitflow.work/whatsapp` to **Valid OAuth redirect URIs**.
4. Open **Facebook Login for Business > Configurations** and create a custom configuration with the **WhatsApp Embedded Signup** login variation, both permissions above and a token that never expires. Meta's ready-made template gives a 60-day token, so clients would have to connect again every two months.
5. Set these values on the server. Never commit them.

   | Setting | Value |
   | --- | --- |
   | `ORBIT_META_APP_ID` | App ID from the app dashboard |
   | `ORBIT_META_APP_SECRET` | App secret; checks webhook signatures and exchanges sign-in codes |
   | `ORBIT_META_CONFIG_ID` | ID of the configuration from step 4 |
   | `ORBIT_META_WEBHOOK_TOKEN` | Random text, at least 24 characters |
   | `ORBIT_META_TOKEN_KEY` | Random text, at least 32 characters; encrypts client tokens. Changing it disconnects every number |

6. Set the webhook callback to `https://app.orbitflow.work/api/whatsapp/webhook` with the same webhook token. Subscribe to `messages`, `smb_message_echoes`, `user_preferences`, `message_template_status_update`, `template_category_update` and `account_update`.
7. Turn on WhatsApp for one workspace in the admin dashboard. Test with a number you own: connect, receive a message, reply, get a template approved, send it to one opted-in contact and reply STOP.

Apply migrations `0010`, `0011` and `0012` with the release. The client and admin pages fail without them.

## How it works

| Part | File |
| --- | --- |
| Meta requests, token encryption, connection and templates | `lib/whatsapp-meta.ts` |
| Chats, campaigns and the sending queue | `lib/whatsapp-messages.ts` |
| Incoming events | `lib/whatsapp-webhook.ts` |
| Totals and who can get offers | `lib/whatsapp.ts` |
| Wording and rules shared with the browser | `lib/whatsapp-shared.ts` |
| Screens | `app/whatsapp/`, `app/studio/whatsapp.tsx` |

- **Connection:** Meta's sign-in opens in a popup. The browser gets a one-time code and account IDs; the server exchanges the code and uses the new token to check that the number belongs to that account. The token is encrypted with the workspace ID and never sent to the browser. One number belongs to one workspace.
- **WhatsApp Business app:** a number already on that app can connect and keep working on the phone. Messages typed there appear in the chat as "From your phone" and are not counted as sent by OrbitFlow. Older chat history is not copied.
- **Sending:** messages are saved first, then claimed in groups of 15 with a two-minute lease. Every successful request to `/api/whatsapp`, every webhook and every `/api/runner` call sends the next group, so a campaign usually continues with the page closed. Without a scheduled runner, a campaign whose messages produce no delivery reports waits until someone opens the page.
- **Graph version:** `v27.0`, set once in `lib/whatsapp-meta.ts`.

## Rules that must stay

- WhatsApp is off for every workspace until an admin turns it on. While it is off, the API refuses changes and nothing is sent.
- Outside 24 hours from a person's last message, only an approved template can be sent.
- Offers go only to leads with a phone number, a recorded opt-in that covers offers, and no opt-out. This is checked again just before each message is sent.
- The widget wording covers offers from version 2 (`WHATSAPP_NOTICE_VERSION`). People who agreed to the earlier wording agreed only to updates, so campaigns leave them out.
- Meta has not delivered marketing templates to phone numbers in the United States since April 2025 and gives no end date (checked in December 2026). Chats and utility templates still work. The campaign screen counts the +1 numbers in a group. Canada shares +1, so those people are counted, not left out.
- A STOP reply opts out the contact and every lead with that number, and cancels templates waiting for them. Turning offers off inside WhatsApp does the same for that contact, and only WhatsApp can turn them on again. OrbitFlow has no button that undoes STOP.
- Marketing templates always end with "Reply STOP to opt out".
- A workspace gets 1,000 offers a month (`OFFERS_PER_MONTH` in `lib/subscription.ts`). The admin can set another number for one workspace in the **WhatsApp** tab, stored in `clients.whatsapp_offer_limit`. The month follows India time.
- An offer is any marketing template sent from OrbitFlow, in a campaign or a single chat. Queued offers hold their place. Failed and cancelled ones are given back. Chat replies and utility templates are not limited.
- A campaign that needs more offers than are left does not start. If an admin lowers the limit while one is running, it pauses once the limit is reached.
- A send without a clear answer becomes `needs_review` and is never repeated. A later delivery report can settle it.
- Rate limits retry up to five times. Account problems pause the campaign, and it continues only when someone presses Resume. A campaign that was stuck for more than a day also pauses.

## What it costs

Meta bills each client directly today, so the plan price does not include message charges. These are Meta's INR list rates for messages to India, before GST. They are the same on its October 2026 and January 2027 rate cards.

| Message | Rate for each delivered message |
| --- | --- |
| Marketing | ₹0.8631 |
| Utility and authentication | ₹0.115 |
| Chat replies | ₹0.115 after the first 1,000 a month for each number |

The admin **WhatsApp** tab shows an estimate for this month. It uses the charge type Meta reports with each delivery (`whatsapp_messages.charge`) and the rates in `INDIA_RATES`. Messages to other countries are counted but not priced. Meta's invoice is the final amount. Check the [rate cards](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) each quarter.

### If OrbitFlow should pay instead

Only a Meta [Solution Partner](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-solution-partners) has a credit line that clients can share. Meta must approve the company, and it calls this a lengthy process. OrbitFlow would then owe Meta for every client's messages, even if a client does not pay.

App Review and advanced access are needed either way, so the setup above is not wasted. After approval, connecting a number must also share the credit line and disconnecting must revoke it; see [Managing credit lines](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/share-and-revoke-credit-lines). The wording that says Meta bills the client must change at the same time, on the Subscription page, the Number tab, the campaign summary and the admin tab.

## Limits to tell clients about

- A new number can start chats with 250 people in 24 hours. Meta raises this with good use.
- Template review can take up to 24 hours. The name of a deleted approved template cannot be used again for 30 days.
- Meta needs the client's own payment method. Since October 1, 2026 it also charges for replies above a free monthly tier.
- This version has no scheduled campaigns, no photos or files from OrbitFlow, and no editing of an existing template; copy it into a new one instead.

## Later

Meta moves marketing templates from `/messages` to `/marketing_messages` on October 13, 2027. Change `deliver` in `lib/whatsapp-messages.ts` before then.
