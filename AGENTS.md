# Repository Guidelines

OrbitFlow is a Next.js 16 App Router app built with Vinext/Vite (not `next dev` or `next build`) for Cloudflare Workers, hosted in the owner's Cloudflare account. Start with `docs/HANDOFF.md` for the current state, decisions and next steps. Read `docs/PROJECT-CONTEXT.md` for product rules and `docs/` for feature details. Where docs and code disagree, trust the code, except that the security and consent rules in the docs are mandatory.

## Commands

- `npm run dev` starts Vite on port 5173. `npm start` serves an existing build.
- `npm run build` needs Bash and GNU `timeout`, and stops after 3 minutes (`SITES_BUILD_TIMEOUT` overrides).
- `npm test` builds first, then runs every suite.
- `npx tsc --noEmit` typechecks. There is no npm script for it, and the build is not a substitute.
- `npm run lint` already fails on existing errors. Lint the files you changed with `npx eslint <files>` and add no new errors.
- `npm run db:generate` creates a migration from `db/schema.ts`.

## Tests

- Run one suite with `node --test tests/coaching.test.mjs`. Node 22.13+ works.
- `rendered-html`, `subdomains` and `ui-components` read `dist/`. Run `npm run build` first or they test stale output. The other suites bundle the source directly.
- API suites run real route handlers against in-memory SQLite with every `drizzle/*.sql` file applied. Name new suites `tests/<feature>.test.mjs` and copy the setup from `tests/operations.test.mjs`. If you add a table, check the suite's `reset()` list.
- For changed endpoints, cover success, invalid input and unauthorized access. Mock provider transports; never send real messages or place real calls.
- `voice-gateway/` is a separate package: `npm ci --prefix voice-gateway`, then `npm --prefix voice-gateway test`. The root `npm test` does not cover it.

## Architecture

- `worker/index.ts` is the entrypoint. It handles domain redirects and security headers, and drains the call queue after successful intake POSTs.
- One deployment serves three surfaces, chosen by hostname in `lib/site-domains.ts`. `app/page.tsx` renders marketing (`www`), the owner studio (`admin`) or the client portal (`app`).
- When adding a private page, also add its path to the no-store/noindex condition in `worker/index.ts`.
- Handlers use raw D1 SQL through `database()` in `db/connection.ts`; Drizzle is used for the schema and migrations. Keep `db/schema.ts` and SQL column names in sync.
- Read environment values with `runtimeConfig()`. Add new names to its type and to `.env.example`.
- For workspace APIs, reuse `endpoint`, `body`, `ownerAccess` and `clientAccess` from `lib/operations-access.ts`. Scope every client query by client ID.
- `voice-gateway/` is a standalone Node service for hybrid calling, not part of the Worker. See `docs/hybrid-calling.md`.

## Constraints

- Migrations are additive. Never edit one that has been published. Commit the SQL, snapshot and `drizzle/meta/_journal.json` together.
- No npm script applies migrations to the local D1 database in `.wrangler/state`.
- Google is the only sign-in. Never trust `oai-authenticated-*` or any other identity header: outside ChatGPT Sites, anyone can send them. Local sign-in needs Google OAuth credentials and exactly `http://localhost:5173`. In tests, use `signedIn` from `tests/google-session.mjs`.
- Keep the `project_id` in `.openai/hosting.json`; never create a replacement Site. Once every check passes, a push to `qa` deploys the test site and a push to `main` deploys the live site. Push new work to `qa` first, and never push unfinished work to `main`. The live site and the test site have separate Workers, databases and secrets; read `docs/cloudflare.md` before changing `cloudflare/wrangler.jsonc` or deploying.
- Analytics, WhatsApp and AI-call consent are separate; never infer one from another. Never automatically retry a `needs_review` call or message, because it may already have been delivered.
- The client menu has only Enquiry inbox, WhatsApp, AI tracking and AI calling, each shown when it is on for the workspace. The owner removed Admissions, Team, Operations (`/portal/advanced`) and CSV campaigns; never bring them back, even when merging older work, unless the owner asks.
- Do not invent clients, prices, results or guarantees in public copy. Label simulated examples.
- `components/ui/` and `hooks/use-mobile.ts` are vendored from shadcn. Avoid restyling or lint-fixing them.
- `public/widget/v1.js` is a hand-written script embedded on customer sites. Keep it backward compatible.
- Use the shared `components/motion-orchestrator.tsx` instead of adding per-page reveal effects, and respect the motion controls.

## Style, commits and pull requests

- Use two-space indentation in new code, but match dense existing files and do not reformat them. Shared filenames are kebab-case. `@/` resolves to the repository root.
- Write short, imperative commit subjects, such as "Show scheduled time for queued AI calls", with one focused change per commit.
- In pull requests, describe user-visible impact, link issues, and report lint and test results. Include screenshots for visual changes, and flag migrations and new configuration.
- Never commit secrets, `.env` files, OAuth downloads or customer data.
