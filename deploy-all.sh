#!/usr/bin/env bash
# Deploys everything, in the safe order:
#   1. checks you are signed in to Cloudflare
#   2. backs up the D1 database  → backend/backups/backup-<date-time>.sql
#   3. applies new database migrations (nothing happens if there are none)
#   4. deploys the backend API, then checks it answers
#   5. builds and deploys the frontend, then checks the API answers through the site's /api/
# Stops at the first step that fails, so the frontend never goes out without its backend.
#
# Run from the repository root:   npm run deploy:all
set -euo pipefail

cd "$(dirname "$0")"

API_URL="https://brand-workspace-api.yesmadam-brand.workers.dev/api/v1"
SITE_URL="https://ym-brand.pages.dev"
DATABASE="brand-workspace"
STAMP="$(date +%Y-%m-%d-%H%M)"

START_ALL=$SECONDS
STEP_START=$SECONDS
step() { STEP_START=$SECONDS; printf '\n\033[1;35m==> [%s] %s\033[0m\n' "$(date +%H:%M:%S)" "$1"; }
done_step() { printf '\033[1;32m✓ Done: %s (%ss)\033[0m\n' "$1" "$((SECONDS - STEP_START))"; }
fail() { printf '\n\033[1;31m✗ %s\033[0m\n' "$1"; exit 1; }
trap 'fail "Stopped: the step above failed. Nothing after it was deployed."' ERR

step "1/6 Checking the Cloudflare sign-in"
(cd backend && npx wrangler whoami >/dev/null 2>&1) || fail "Not signed in. Run: cd backend && npx wrangler login"
done_step "signed in"

step "2/6 Backing up the database"
mkdir -p backend/backups
(cd backend && npx wrangler d1 export "$DATABASE" --remote --output="backups/backup-$STAMP.sql")
echo "Saved backend/backups/backup-$STAMP.sql (contains passwords — keep it private)."
done_step "backup"

step "3/6 Applying database migrations (answer yes if asked)"
(cd backend && npx wrangler d1 migrations apply "$DATABASE" --remote)
done_step "migrations"

step "4/6 Deploying the backend API"
(cd backend && npx wrangler deploy)
done_step "backend deployed"

step "5/6 Checking the API"
curl -fsS --retry 5 --retry-delay 3 "$API_URL/health" >/dev/null || fail "The API did not answer at $API_URL/health"
done_step "API is up"

step "6/6 Building and deploying the frontend"
npm --prefix frontend run deploy
curl -fsS --retry 5 --retry-delay 3 "$SITE_URL/api/v1/health" | grep -q '"ok"' \
  || fail "The site is up, but the API through it ($SITE_URL/api/v1/health) did not answer. See backend/DEPLOYMENT.md, Part 6."
done_step "frontend deployed, API answers through the site"

printf '\n\033[1;32m✓ All deployed in %ss.\033[0m  Site: %s  (refresh with Cmd+Shift+R)\n' "$((SECONDS - START_ALL))" "$SITE_URL"
echo "If something is wrong: backend → cd backend && npx wrangler rollback ; data → backend/DEPLOYMENT.md section 4.2"
