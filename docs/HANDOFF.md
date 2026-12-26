# OrbitFlow handoff

Last updated: 26 December 2026

Read this first if you are new to the project, whether you are a person or an AI agent. It says where the work stands, what the owner decided, what comes next and what usually goes wrong. The details live in the files below, so they are not repeated here.

| File | What it covers |
| --- | --- |
| `AGENTS.md` | Commands, tests, architecture and coding rules |
| `docs/PROJECT-CONTEXT.md` | Product background, brand, hosts, sign-in, privacy and AI calling history (written in September) |
| `docs/whatsapp.md` | Client WhatsApp: Meta setup, rules, limits and costs |
| `docs/billing.md` | Subscriptions, UPI Autopay, cards, prices by region, retries, invoices, the lock and going live |
| `docs/cloudflare.md` | The live and test sites on Cloudflare, the domain, and what is left of the move |
| `docs/CLIENT-OPERATIONS.md` | Leads, follow-ups and admin dashboard |
| `docs/DESIGN-MOTION.md` | Look, layout and motion rules |
| `docs/ai-calling.md`, `docs/hybrid-calling.md` | AI calling and the separate `voice-gateway/` service |

If this file and the code disagree, trust the code, then correct this file. The security and consent rules in the docs are mandatory.

## The product in short

OrbitFlow helps service businesses follow up on their leads. The first clients are in India; since 26 December 2026 the owner’s focus is the United States, the United Kingdom and the European Union, so nothing on the public site may assume one country or one kind of business. The owner sells it as a monthly subscription. Each client business gets one private workspace. One deployment serves three sites:

| Site | Who uses it | Main paths |
| --- | --- | --- |
| `www.orbitflow.work` | Public | Marketing page, contact form, `/privacy`, `/terms` and `/refunds` |
| `admin.orbitflow.work` | Only the owner | `/studio`: Dashboard, Inbox, WhatsApp, Help & Support |
| `app.orbitflow.work` | Clients | `/portal` (enquiry inbox), `/whatsapp`, `/tracking`, `/calling`, `/subscription` |

## Working with the owner

- The owner writes in Hinglish. Reply in simple Hinglish, in Roman script. Code, docs and the site itself stay in English.
- Sign-in is Google only. The owner removed ChatGPT sign-in on 25 December 2026.
- Use the design skills by Emil Kowalski (<https://github.com/emilkowalski/skills>) for interface work, and follow `docs/DESIGN-MOTION.md`. Admin is light, the client workspace is dark, and the accent is `#ff8a5f`. A workspace with its own logo takes its colours from the logo, and is light or dark to suit it.
- Check interface changes in a real browser from 320px to 1440px wide.
- Never invent clients, numbers, prices or results. Show zero when there is nothing to count.
- Do not commit, push or deploy unless the owner asks. When every check passes, a push to `qa` deploys the test site and a push to `main` deploys the live site.

## Where things stand

The live site runs in the owner's own Cloudflare account since 26 December 2026, next to a separate test site. Both started with empty databases, because the owner does not want the old data copied. The old ChatGPT Site still exists without its domains. See `docs/cloudflare.md`.

Since 26 December 2026 the live site has Razorpay **live** keys, on the owner's request, so subscribing there charges real money. The test site keeps test keys. Do not run `git checkout`, `git clean`, `git stash` or `git reset` on uncommitted work.

| Area | State |
| --- | --- |
| Admin dashboard, inbox, support requests, archive and restore | Built |
| Client workspace and marketing redesign | Built |
| Public site rewritten for the US, UK and EU, terms and refund pages, a widget with each business’s own services, phone numbers by country | Built and tested, **not deployed yet** |
| Feature switches for each workspace | Built. AI tracking, WhatsApp and AI calling tabs show only when the admin turns them on |
| Client logo, with a dashboard theme chosen by Gemini | Live since 26 December 2026 |
| WhatsApp for clients: connect, chats, templates, campaigns | Built and tested against a fake Meta. **No real Meta account has been connected and no real message sent** |
| Monthly offer limit and Meta cost estimate | Built. Payment for extra offers does not exist |
| Card payment, and prices in dollars, pounds and euros | Built and tested, **not deployed yet**: it needs migration `0017`. A card payment worked in Razorpay test mode. Payment outside India stays closed until Razorpay approves International Cards; see `docs/billing.md` |
| Subscriptions with UPI Autopay, invoices and admin totals | Live with Razorpay live keys. Subscribing and cancelling were tried with test keys only. **No real payment yet.** The owner turns the client lock on or off on the admin dashboard |
| AI calling | Older work with an unsolved delivery problem. See "AI calling" in `docs/PROJECT-CONTEXT.md` |

Commit `d938b14` renumbered the migrations: `0008_flippant_mindworm` came first on the live database, so the workspace and WhatsApp migrations are now `0009` to `0013`. Billing added `0014_subscriptions`, the lock switch added `0015_platform_settings`, client logos add `0016_workspace_brands`, and currencies add `0017_subscription_currency`.

## What the owner decided

**Plans**
- Basic is ₹2,999 a month in India, $49 in the United States and everywhere else, £39 in the United Kingdom and €45 in the European Union: enquiry inbox, follow-ups, AI tracking and WhatsApp marketing.
- AI Premium is ₹5,999 a month: everything in Basic plus AI calling. It stays disabled as "Coming soon". Clients who already have AI calling keep it until Premium opens.
- Payment uses Razorpay, charged every month: UPI Autopay or a card in India, and a card elsewhere.
- A failed payment is tried again every day, then the subscription is cancelled. The owner asked for five retries, but Razorpay allows three.
- Clients can download every invoice as a PDF from "Manage subscription".
- WhatsApp and AI tracking turn on by themselves with the first payment. The admin can turn them off.
- The invoice shows only "OrbitFlow" as the seller for now. The owner will decide later about a business name, address and GSTIN.
- The workspace opens only for subscribers. The owner can open every workspace without a subscription. A prompt to subscribe shows once a day.
- Admin shows subscribed clients, clients without a subscription and total revenue.

**Public site**
- One message: no lead left waiting. It sells the product as it is today, with one call to action, "Get a demo". Use words that suit both the US and the UK: "lead" and "request", not "enquiry", "counsellor" or "institute".
- Prices follow the visitor's country, as in the app. Launch, Grow and Evolve are gone, because their rupee prices had no foreign version. **Custom** replaced them, with a quote instead of a price. The agent chose that; the owner has not confirmed it.
- Meta does not deliver WhatsApp offers to phone numbers in the United States. The page, the FAQ and the campaign screen say so. Keep that until Meta changes it.
- Refund rule: no refunds, cancel any time, and the workspace stays open until the paid month ends. The owner still has to review the text of `/terms`, `/refunds` and `/privacy`.
- Never claim GDPR compliance or that payment outside India is open.

**Client logo**
- The admin can choose a logo while creating a workspace, or later from "Edit workspace". The client's workspace shows it and takes its colours. The owner wants Gemini to choose the theme at that moment, light or dark to suit the logo, and the choice to be saved with the workspace. A workspace without a logo keeps the OrbitFlow look exactly. See "Client brands" in `docs/DESIGN-MOTION.md`.
- Sign-in, the admin dashboard, invoices and Razorpay checkout stay OrbitFlow.

**Client menu**
- Only Enquiry inbox, WhatsApp, AI tracking and AI calling, each shown when it is on for the workspace. Admissions, Team, Operations and CSV campaigns were removed on purpose. `tests/subdomains.test.mjs` fails if another tab appears.
- The owner manages members from "Access & setup" in the enquiry inbox. Everyone added there becomes a workspace `admin`, because the Team page was the only screen for roles. Members from before roles existed are `operator`, so they cannot connect WhatsApp or change AI calling until the owner adds the same email there again.
- The Pride Ecotech website (`/pride-ecotech`) and its data stay. The campaign API also stays, but has no screen.

**Access**
- `?client=` in the address is only a request. The server always checks the signed-in user, and another workspace's ID is replaced with the user's own. Use `openWorkspace` in `lib/workspace-page.ts` for every new client page.

**WhatsApp**
- OrbitFlow has one Meta app. Clients do not need a developer account; each one connects their own number with their own Facebook login.
- Clients pay Meta directly for messages today. The plan price does not include those charges.
- The owner wants OrbitFlow to pay Meta instead. That needs Meta's approval as a Solution Partner, so it cannot be done in code alone. Until then OrbitFlow works as a Tech Provider.
- Every workspace gets 1,000 offers a month. The admin can change this for one workspace. Sending 100 offers a day costs about ₹3,055 a month with GST, more than the Basic price, so do not promise unlimited messages.
- The website widget's WhatsApp permission covers offers. People who agreed to the older wording do not get offers.
- A STOP reply is permanent. A send without a clear answer is never repeated.

## What comes next

| # | Task | Who | Waiting for |
| --- | --- | --- | --- |
| 1 | Razorpay webhook secret | Agent | Done on Cloudflare: a signed event answers 200 |
| 2 | Create the Meta app, verify the business, pass App Review | Owner | Steps in `docs/whatsapp.md` |
| 3 | Set the five `ORBIT_META_*` values and test with a real number | Owner and agent | Task 2 |
| 4 | Create the Razorpay account | Owner | Done. Test keys go only in the local `.env` |
| 5 | Publish the lock switch | Agent | Done |
| 6 | Try one live payment. Live keys are set, UPI Autopay is on in the Razorpay account, and webhooks exist in both Razorpay modes with the same secret | Owner | Step 4 of "Going live" in `docs/billing.md` |
| 6b | Open payment outside India: Udyam certificate, change the Razorpay account to Sole Proprietorship, publish the policy pages (written, not deployed yet), activate International Cards | Owner, then agent | "Prices and regions" in `docs/billing.md` |
| 6c | Switch on OrbitFlow’s own visitor tracking on the live site. The page asks for site `a17be54e-…`, which does not exist in the new live database, so the widget answers 404 and "Privacy & activity" never appears | Agent | The owner’s OK to add the row |
| 7 | Schedule every background task | Agent | Done as a Cloudflare cron |
| 8 | Finish the Cloudflare move: clients and new keys | Owner and agent | "Still to do" in `docs/cloudflare.md` |
| 9 | Apply to become a Solution Partner, then share the credit line with clients | Owner, then agent | Meta's approval |

About task 7: `runAll` in `lib/runner.ts` runs everything. Work that was due over 24 hours ago is held as `waited_too_long` instead of being sent, and the owner can retry it. Client campaigns also move forward on every successful request to `/api/whatsapp` and every Meta webhook.

**Questions the owner has not answered**
- Should the workflow controls (on or off, retry, "Process due runs") move to the admin dashboard?

**Not in this version:** scheduled campaigns, sending photos or files, and editing an existing WhatsApp template.

## Things that go wrong

- **Provider requests:** use `redirect: "manual"`. Cloudflare Workers reject `redirect: "error"`. Several older WhatsApp, HubSpot, email and AI requests used it and probably failed live. They are fixed here but not checked live.
- **Several sessions:** other AI sessions also push to GitHub and publish. Run `git fetch` and compare with `origin/main` before starting.
- **D1 search:** patterns for `LIKE` over 50 bytes fail, and a Hindi name can pass that. Use `instr`, as in `lib/whatsapp-messages.ts`.
- **Missing migrations:** without `0008` to `0017`, the client and admin pages fail.
- **Local migrations:** Wrangler's local simulator does not run on the owner's machine because its GLIBC is too old. Remote commands such as `deploy` and `d1 execute --remote` do run. The last three were applied to the SQLite file under `.wrangler/state` with Node's `node:sqlite`, then recorded in `d1_migrations`. Back up the file first.
- **Local sign-in:** `npm run dev` accepts only Google sign-in on `http://localhost:5173`. To look at private pages without it, the earlier work served `dist/` from a small Node server with an in-memory database, a stub for `cloudflare:workers`, fake Meta replies and a test Google session. It was kept in `/tmp/opencode/preview`, outside the repository, and may be gone.
- **Builds:** several suites and that preview read `dist/`. Do not build while one of them is running.
- **Test output:** a failing suite can print the whole bundle. Shorten the lines, for example with `| cut -c1-260`.
- **Real sends:** never send a real message or place a real call in a test.

## Keeping this file useful

Update it when a decision changes, a task finishes or something new blocks the work. Change the date, keep it short, and put details in the feature's own document. Never add keys, tokens, phone numbers or customer data.
