#!/usr/bin/env bash
# Builds, applies new migrations and deploys to Cloudflare. See docs/cloudflare.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

ORBIT_HOST=cloudflare npm run build
npx wrangler d1 migrations apply DB --remote --config cloudflare/wrangler.jsonc
npx wrangler deploy --config dist/server/wrangler.json
