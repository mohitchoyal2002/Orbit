#!/usr/bin/env bash
# Builds, applies new migrations and deploys the test site, or the live site with "live". See docs/cloudflare.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

case "${1:-test}" in
  test) site="" ;;
  live) site="live" ;;
  *) echo "Usage: $0 [test|live]" >&2; exit 1 ;;
esac

CLOUDFLARE_ENV="$site" ORBIT_HOST=cloudflare npm run build
npx wrangler d1 migrations apply DB --remote --config cloudflare/wrangler.jsonc --env "$site"
npx wrangler deploy --config dist/server/wrangler.json
