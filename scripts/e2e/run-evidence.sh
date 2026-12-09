#!/usr/bin/env bash
# Usage: scripts/e2e/run-evidence.sh [spec-filter]   (stack must be up; resets state first)
set -u
cd "$(dirname "$0")/../.."
export WEB_URL=${WEB_URL:-http://localhost}
EVIDENCE_NO_RESET=0 true
sleep 6
pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.evidence.config.ts "$@"
