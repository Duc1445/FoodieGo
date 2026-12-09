#!/usr/bin/env bash
# Clean slate between e2e layers: re-seed Postgres and drop the dispatch / realtime keys in Redis.
set -e
cd "$(dirname "$0")/../.."
docker exec foodiego-redis sh -c 'redis-cli -a "${REDIS_PASSWORD:-redis123}" --no-auth-warning --scan --pattern "gf:*" | grep -v "gf:fencing" | xargs -r redis-cli -a "${REDIS_PASSWORD:-redis123}" --no-auth-warning del >/dev/null' || true
pnpm demo:reset > /dev/null
docker restart foodiego-driver-bot >/dev/null 2>&1 || true
