# FoodieGo Opaque-Box E2E Test Suite (`tests/e2e`)

Requirement-driven, opaque-box end-to-end test suite verifying FoodieGo (`v2_update` R1–R6, R8, R9 + `chat-review-service` `:3006` + `apps/web` `:8080`) exclusively through public HTTP endpoints, Prometheus metrics, Docker container controls, and Playwright browser sessions.

Zero internal imports from `apps/*` or `packages/*`, zero mocks, and zero direct database mutations during test runs. One test (`T5-M08`) reads the stock tables through a read-only SQL session.

---

## Prerequisites

1. **Runtime Tools**
   - Node.js `>= 24` (`node --test` built-in runner)
   - `pnpm` (`>= 10`). **Windows PowerShell note:** invoke via `cmd /c pnpm ...` or `pnpm.cmd ...` because `pnpm.ps1` may be blocked by execution policy.
   - Playwright (`@playwright/test@1.61.1` + `chromium` already installed in `apps/web`).
   - Docker & Docker Compose v2 (for live stack & `destructive/` container drills).

2. **Monitoring Port Isolation**
   - Do **NOT** start FoodieGo's `prometheus` (`:9090`) or `grafana` (`:3100`) containers when bringing up the stack (`gofood-monitoring` already binds `:9090` / `:3300`).
   - Destructive tests only toggle `chat-review-service`, `payment-service`, and `inventory-service` and never touch monitoring containers.

3. **Demo Seed & `inventory_stock` Check**
   - Reset and seed deterministic demo data before live execution:
     ```powershell
     cmd /c pnpm demo:reset
     ```
   - Verify `inventory_stock` rows exist for seeded `menu_items` (e.g. `00000000-0000-4000-6666-000000000001..`). If `inventory_stock` is empty, inventory reservation during checkout will fail with `ReservationFailed`.
   - Accepted orders use up stock (1,000 per seeded dish). Run `demo:reset` again to refill it.

---

## Environment Variables

All defaults align with `docker-compose.yml`:

| Variable | Default | Purpose |
|---|---|---|
| `GATEWAY_URL` | `http://localhost:3000` | Public API Gateway base URL |
| `WEB_URL` | `http://localhost:8080` | Web frontend base URL (`nginx` container) |
| `ORDER_METRICS_URL` | `http://localhost:3003` | `order-service` `/metrics` exposition endpoint |
| `CHAT_URL` | `http://localhost:3006` | `chat-review-service` direct URL (for internal-token `401` guard check) |
| `JWT_SECRET` | `supersecretjwtkey` | HS256 signing secret matching Gateway (`R8` negative JWT tests) |
| `PAYMENT_URL` | `http://localhost:3005` | `payment-service` direct URL (for internal-token `401` guard check) |
| `WEBHOOK_SECRET` | `mock-secret` | PSP HMAC-SHA256 webhook secret (`R8` webhook tests) |
| `INTERNAL_SERVICE_TOKEN` | `dev-only-internal-token` | Internal token used solely for negative spoof-strip verification |
| `ALLOWED_ORIGIN` | `http://localhost:8080` | Allowed CORS origin matching `ALLOWED_ORIGINS` |
| `QA07_ITERATIONS` | `10` | Iterations per attack vector in `07-qa07-security-sweep.test.mjs` (`15` vectors * `10` = `150+` probes) |
| `QA05_BURST_ORDERS` | `40` | Concurrent checkout burst size in `01-qa05-chat-isolation.test.mjs` |

---

## Suite Structure & Coverage (`N = 12` Features)

- **`helpers/`**: Shared opaque-box HTTP client, JWT crafter, HMAC webhook signer, catalog/checkout fixtures, and safe `docker compose` wrapper.
- **`api/`** (`8` files): Non-destructive API tests covering F1–F8, F12, Tier 3 pairs (`T3-P01`..`T3-P10`, `T3-P13`, `T3-P14`), and Tier 4 workloads (`T4-W03`, `T4-W04`, `T4-W05`, `T4-W08`).
- **`destructive/`** (`2` files): Sequential container stop/start drills (`QA-05` chat isolation + 3-fail/5s CB recovery `T4-W02`, and RabbitMQ queue durability `T4-W06`). Always restores containers in `finally`.
- **`browser/`** (`3` files): Playwright `:8080` 4-role E2E (`T4-W01`, `T3-P11`), RBAC/guard negative specs (`F10`), and degraded chat / review guards (`F11`, `T3-P12`, `T4-W07`).

---

## Run Commands

### 1. Pre-Live Static / Syntax / Discovery Checks (Safe Anytime)
```powershell
# Syntax check all .mjs files
Get-ChildItem -Recurse tests/e2e -Filter *.mjs | ForEach-Object { node --check $_.FullName }

# Dry-run Node test discovery (0 tests executed)
node --test --test-name-pattern="__dry_run_only__" tests/e2e/api/*.test.mjs tests/e2e/destructive/*.test.mjs

# Playwright test discovery
cmd /c pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts --list

# TypeScript check on browser specs & config
cmd /c pnpm --filter web exec tsc --noEmit -p ../../tests/e2e/tsconfig.json
```

### 2. Live Execution (Against Running Docker Stack)
```powershell
# 1. Non-destructive API suite (F1-F8, F12, QA-07)
node --test tests/e2e/api/*.test.mjs

# 2. Sequential destructive container drills (QA-05 CB + RabbitMQ durability)
node --test --test-concurrency=1 tests/e2e/destructive/*.test.mjs

# 3. 4-Role Playwright Browser E2E on http://localhost:8080
cmd /c pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts
```
