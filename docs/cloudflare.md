# OrbitFlow on Cloudflare

The live site moved from ChatGPT Sites to the owner's own Cloudflare account on 26 December 2026. It **started with an empty database**: the old clients, leads, invoices and opt-outs were not copied (owner's decision).

There are two sites on Cloudflare, each with its own Worker, database and secrets:

| | Test site | Live site |
| --- | --- | --- |
| Worker and database | `orbitflow` | `orbitflow-live` |
| Settings in `cloudflare/wrangler.jsonc` | Top level | `env.live` |
| Address | <https://orbitflow.orbitflow-work.workers.dev> | `www`, `app`, `admin` and the bare `orbitflow.work` |
| Deploy | `npm run deploy:cloudflare` | `npm run deploy:cloudflare -- live` |
| Wrangler commands | `--env ""` | `--env live` |

Both use Razorpay test keys and the five-minute schedule. The account is on Workers Paid.

## What changed from ChatGPT Sites

| Part | On ChatGPT Sites | On Cloudflare |
| --- | --- | --- |
| Settings | `.openai/hosting.json` and `vite.config.ts` | `cloudflare/wrangler.jsonc` |
| Publishing | From ChatGPT | `npm run deploy:cloudflare -- live`, or GitHub once it is turned on |
| Migrations | Applied while publishing | Applied by the same command, before the new code goes live |
| Every five minutes | A GitHub workflow ran only the calling queue (removed) | A cron in `cloudflare/wrangler.jsonc` runs calls, follow-ups, alert emails, monthly reports, campaigns and cleanup (`runAll` in `lib/runner.ts`) |
| Secrets | Sites settings | `npx wrangler secret put NAME --config cloudflare/wrangler.jsonc --env live` |

`npm run dev` and a normal `npm run build` do not read `cloudflare/wrangler.jsonc`. Only `ORBIT_HOST=cloudflare`, which the deploy script sets, does.

## Rules

- Never put keys in `cloudflare/wrangler.jsonc`. The database ID in it is not a secret.
- **Keep the old Site for now.** It holds the only copy of the old data, including people who asked not to be contacted. Check it before importing an old contact list into the new site.
- `/api/admin/export` gives the owner every row as SQL, except sign-in sessions and rate limits. The file holds customer data: keep it outside the repository and delete it after use. To restore it into an empty database, use `npx wrangler d1 execute orbitflow-live --remote --config cloudflare/wrangler.jsonc --env live --file FILE.sql`.
- Keep the Workers Paid plan. Pages use 20 to 110 ms of CPU for each request (measured on 25 December 2026), and the Free plan allows 10 ms.
- Keep the test site as it is (owner's decision). Never give both sites the same database.

## Domain and email

`orbitflow.work` is registered at GoDaddy, but its DNS is managed in Cloudflare (`kobe.ns.cloudflare.com` and `mary.ns.cloudflare.com`). Changes made in GoDaddy's DNS page have no effect. "Always Use HTTPS" is on.

- The four website names are Worker custom domains, listed as `routes` in `env.live`. Wrangler manages their records.
- Mailbox at GoDaddy: two `MX` records, the SPF `TXT`, `_dmarc`, `secureserver1._domainkey`, `secureserver2._domainkey`, `email` and `_autodiscover._tcp`. Never delete these.
- Email sent by the app through Resend: `send` (`MX` and `TXT`) and `resend._domainkey`. Never delete these.
- The `_cf-custom-hostname` and `_openai-site-verification` records belonged to ChatGPT Sites and do nothing now.

The Google client "OrbitFlow Local Development" accepts sign-in from `localhost:5173`, the test site and the three live names. ChatGPT Sites used the other client, "Orbit flow". On the test site, the admin dashboard is at `/studio` and the client workspace at `/portal`.

## Still to do

### 1. Set up the clients again

Create the workspaces and members again. Their IDs, intake keys and widget codes are new, so replace them on client websites. AI calling needs `ORBIT_SARVAM_VOICE_KEY` and a new connector for each workspace ID.

### 2. Change the keys

The owner pasted the keys into a chat on 25 December. Replace the Resend, Google, Gemini, Sarvam and Razorpay keys, and the Razorpay webhook secret, before real payments start.

### 3. Deploy from GitHub

In the GitHub repository, add the secrets `CLOUDFLARE_API_TOKEN` (permissions: Workers Scripts edit, D1 edit) and `CLOUDFLARE_ACCOUNT_ID`, and set the variable `CLOUDFLARE_DEPLOY` to `on`. Every push to `main` then deploys after all tests pass. To stop, change the variable.

### 4. Clean up after a few quiet days

Once the owner is sure the old data is not needed, close the old Site. Then remove what only Sites needed: `.openai/`, `build/sites-vite-plugin.ts`, the release artifact in `production-ci.yml`, the old address in `lib/google-auth.ts`, and `docs/SUBDOMAINS.md`.
