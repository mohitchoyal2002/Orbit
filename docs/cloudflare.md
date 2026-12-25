# Moving OrbitFlow to Cloudflare

The owner decided on 25 December 2026 to move the site from ChatGPT Sites to their own Cloudflare account. The live site stays on Sites until step 4. Nothing here has been deployed yet.

## What is different on Cloudflare

| Part | On ChatGPT Sites | On Cloudflare |
| --- | --- | --- |
| Settings | `.openai/hosting.json` and `vite.config.ts` | `cloudflare/wrangler.jsonc` |
| Publishing | From ChatGPT | `npm run deploy:cloudflare`, or GitHub once it is turned on |
| Migrations | Applied while publishing | Applied by the same command, before the new code goes live |
| Every five minutes | `.github/workflows/voice-runner.yml` runs only the calling queue | A cron in `cloudflare/wrangler.jsonc` runs calls, follow-ups, alert emails, monthly reports, campaigns and cleanup (`runAll` in `lib/runner.ts`) |
| Secrets | Sites settings | `npx wrangler secret put NAME --config cloudflare/wrangler.jsonc` |

`npm run dev` and a normal `npm run build` do not read `cloudflare/wrangler.jsonc`. Only `ORBIT_HOST=cloudflare`, which the deploy script sets, does.

## Rules during the move

- **Never run two senders.** The test site holds a copy of real leads. Until step 4, keep `crons` empty and leave out the calling, WhatsApp and email values: `ORBIT_SARVAM_VOICE_KEY`, `ORBIT_VOICE_CONNECTORS_JSON`, `ORBIT_PRIDE_VOICE_CONNECTOR_JSON`, `ORBIT_HYBRID_VOICE_*`, `ORBIT_CONNECTORS_JSON`, `ORBIT_COACHING_CONNECTORS_JSON`, `ORBIT_META_*` and `ORBIT_RESEND_KEY`. Otherwise both sites can call or message the same person.
- **An export holds customer data.** Keep it outside the repository and delete it after the move.
- Never put keys in `cloudflare/wrangler.jsonc`. The database ID in it is not a secret.

## Steps

### 1. Publish this version on Sites

The export and the Google-only sign-in must be live there first. A member who joined with ChatGPT is locked out from then on: add the same email again in "Access & setup", and they can sign in with Google.

### 2. Create the test site

1. `npx wrangler login`, then `npx wrangler d1 create orbitflow`. Put the ID in `cloudflare/wrangler.jsonc`.
2. `npm run deploy:cloudflare`. It prints the test address, `https://orbitflow.ACCOUNT.workers.dev`.
3. Set the secrets: `ORBIT_ADMIN_EMAIL`, `ORBIT_RATE_LIMIT_SALT`, `ORBIT_GOOGLE_CLIENT_ID`, `ORBIT_GOOGLE_CLIENT_SECRET`, the three `ORBIT_RAZORPAY_*` test values and `ORBIT_TEST_ORIGIN` with the test address.
4. In the Google client, add `https://orbitflow.ACCOUNT.workers.dev/api/auth/google/callback` as a redirect URI.

On the test address, the admin dashboard is at `/studio` and the client workspace at `/portal`.

### 3. Copy the data and check

1. As the owner, open `https://admin.orbitflow.work/api/admin/export`. It downloads one SQL file with every row except sign-in sessions and rate limits. The last line must be `-- complete`.
2. Import it into the new database before anyone uses it: `npx wrangler d1 execute orbitflow --remote --config cloudflare/wrangler.jsonc --file FILE.sql`. If a row already exists, the import stops. Start again with an empty database.
3. Open `/api/admin/export` on the test address and compare the two files with `diff`. They must match, except for rows that changed on the live site in between.
4. Check sign-in, the dashboard, one client workspace, an invoice PDF and an enquiry form.

### 4. Move the domains

1. Add `orbitflow.work` to Cloudflare and compare every DNS record with GoDaddy before changing anything. **Email runs on GoDaddy**: `MX` (`smtp.secureserver.net`, `mailstore1.secureserver.net`), the SPF `TXT` record, `_dmarc` and any DKIM or autodiscover records must be there, or email stops.
2. In GoDaddy, turn DNSSEC off if it is on. Then change the nameservers to the two Cloudflare gives.
3. Import a fresh export into an empty database, as in step 3, at a quiet time.
4. Set the remaining secrets and delete `ORBIT_TEST_ORIGIN`. `ORBIT_META_TOKEN_KEY` and `ORBIT_RUNNER_TOKEN` must be the same values as on Sites.
5. Remove the old `www`, `app`, `admin` and root records that point to Sites, and add all four names as custom domains of the Worker. The site is unavailable for a short time here.
6. Set `workers_dev` to `false` and `crons` to `["*/5 * * * *"]`, delete `.github/workflows/voice-runner.yml`, and deploy.
7. Take one more export from the old `chatgpt.site` address and look for enquiries that arrived there during the change.
8. Check a signed Razorpay webhook, sign-in on all three sites, and email in both directions.

If something fails, point the four names back to Sites. Data saved on Cloudflare in the meantime has to be copied back by hand.

### 5. Deploy from GitHub

In the GitHub repository, add the secrets `CLOUDFLARE_API_TOKEN` (permissions: Workers Scripts edit, D1 edit) and `CLOUDFLARE_ACCOUNT_ID`, and set the variable `CLOUDFLARE_DEPLOY` to `on`. Every push to `main` then deploys after all tests pass. To stop, change the variable.

### 6. Clean up after a few quiet days

Close the old Site, delete the exports, and remove what only Sites needed: `.openai/`, `build/sites-vite-plugin.ts`, the release artifact in `production-ci.yml`, the old address in `lib/google-auth.ts`, and `docs/SUBDOMAINS.md`.
