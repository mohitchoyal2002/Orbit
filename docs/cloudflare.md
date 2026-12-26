# OrbitFlow on Cloudflare

The live site moved from ChatGPT Sites to the owner's own Cloudflare account on 26 December 2026. It **started with an empty database**: the old clients, leads, invoices and opt-outs were not copied (owner's decision).

There are two sites on Cloudflare, each with its own Worker, database and secrets:

| | Test site | Live site |
| --- | --- | --- |
| Worker and database | `orbitflow` | `orbitflow-live` |
| Settings in `cloudflare/wrangler.jsonc` | Top level | `env.live` |
| Address | <https://orbitflow.orbitflow-work.workers.dev> | `www`, `app`, `admin` and the bare `orbitflow.work` |
| Deploy | Push to `qa`, or `npm run deploy:cloudflare` | Push to `main`, or `npm run deploy:cloudflare -- live` |
| Wrangler commands | `--env ""` | `--env live` |

The live site uses Razorpay live keys and the test site uses test keys. Both run the five-minute schedule. The account is on Workers Paid.

## What changed from ChatGPT Sites

| Part | On ChatGPT Sites | On Cloudflare |
| --- | --- | --- |
| Settings | `.openai/hosting.json` and `vite.config.ts` | `cloudflare/wrangler.jsonc` |
| Publishing | From ChatGPT | A push to `main`, or `npm run deploy:cloudflare -- live` |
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

## Deploying from GitHub

Push new work to `qa` first and look at it on the test site. Then merge `qa` into `main` to put it on the live site.

`.github/workflows/production-ci.yml` runs on every push to `qa` and `main`:

1. **Check:** migrations, types, the build, all tests and the calling gateway's tests. If one fails, nothing is deployed and the site stays as it was.
2. **Deploy:** new migrations, then the new code. `qa` goes only to the test site, and `main` only to the live site.
3. **Look:** the marketing, client and admin pages must open. If one doesn't, the run turns red, but the new version stays up. To go back, use `npx wrangler rollback --name orbitflow-live`, or `--name orbitflow` for the test site. It does not undo migrations.

A migration counts as published once it is on `qa`, because the test database already has it. Fix it with a new migration.

A pull request runs only the checks. "Run workflow" on the Actions page repeats a deploy without a new commit. To stop both deploys, set the repository variable `CLOUDFLARE_DEPLOY` to `off`.

It uses two repository secrets (Settings, Secrets and variables, Actions), added on 26 December 2026:

- `CLOUDFLARE_ACCOUNT_ID`: `a76c1566b5ef4c2fe6485f3f3d2f249d`.
- `CLOUDFLARE_API_TOKEN`: to replace it, [create a new one with the permissions filled in](https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_routes%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22d1%22%2C%22type%22%3A%22edit%22%7D%5D&name=GitHub%20deploy). It needs edit access to Workers Scripts, D1 and Workers Routes for `orbitflow.work`, and nothing else.

The app's own keys are not in GitHub. They stay in Cloudflare, and a deploy keeps them.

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

The owner pasted the keys into a chat on 25 and 26 December. Replace the Resend, Google, Gemini, Sarvam and Razorpay keys, and the Razorpay webhook secret. The live Razorpay keys are already in use, so replace those first.

### 3. Clean up after a few quiet days

Once the owner is sure the old data is not needed, close the old Site. Then remove what only Sites needed: `.openai/`, `build/sites-vite-plugin.ts`, the release artifact in `production-ci.yml`, the old address in `lib/google-auth.ts`, and `docs/SUBDOMAINS.md`.
