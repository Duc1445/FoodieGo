# driver-bot

Simulated drivers and customers for demos and load tests. Bots are real driver accounts
(`users.is_simulated=true`, seeded by `pnpm demo:reset`) that log in through the gateway and
use the same public APIs as a driver's browser: `POST /location/online|ping|offline`,
WebSocket `DispatchOffer`, `POST /dispatch/offers/:id/accept`, `POST /orders/:id/driver-status`.
They walk real OSM roads from `@foodiego/geo` at 20-35 km/h, one ping every 3 s.

- `src/bot.js` one driver: idle wandering, accept (~85%, 2-6 s delay), pickup, dropoff, dead zone.
- `src/fleet.js` bots per city; start rate 20 logins/s; peak (set `fraction` offline) and peak-end.
- `src/customer-burst.js` simulated customers place ride orders (`quoteRide` then `createRide`).
- `src/index.js` reads `SIM_ACCOUNTS_FILE`, starts `BOTS_DANANG`/`BOTS_HUE` bots (default 0),
  listens on Redis `gf:ctl:bots` (`set-count`, `dead-zone`, `peak`, `peak-end`, `burst`),
  and runs only in enabled cities (`reloadIfChanged` every 2 s).
- Env: `GATEWAY_URL, REALTIME_URL, REDIS_URL, SIM_ACCOUNTS_FILE, SIM_PASSWORD, CITIES_FILE`.
- Tokens are not refreshed; a restart re-logs everyone in.
