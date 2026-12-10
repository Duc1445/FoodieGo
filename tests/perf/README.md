# tests/perf: load measurement harness

Order matters. Run from the repo root.

1. Start the stack: `docker compose up -d` (gateway, location, dispatch-1/2, realtime, redis, prometheus).
2. `pnpm demo:reset` (clears old data and re-seeds the demo accounts).
3. `node tests/perf/seed-drivers.mjs` (inserts 3,000 `perf-dn-NNNN` drivers, writes `out/drivers-01..10.json` and `out/probes.json`).
4. Start the load containers: `docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml up -d load-01 load-02 load-03 load-04 load-05 load-06 load-07 load-08 load-09 load-10` (they start with 0 bots; `run.mjs` sets the count over Redis).
5. `node tests/perf/run.mjs E1` (one or more ids; `--dry` prints the plan without touching Docker).

Before each experiment `run.mjs` checks for a clean start (no order in SEARCHING_DRIVER/ASSIGNED/PICKED_UP, `config/cities.json` unmodified), then restarts the gateway so its Prometheus counters and limiter state start from zero for every experiment. A failed check is saved as that run's `script-error` (with the reasons) and the batch moves on to the next id. Each run is saved in `results/<date>/runs/<ISO>-<exp>.json` with outcome `completed`, `script-error` or `aborted`; the newest `completed` run per experiment is merged into `results/<date>/results.json`. Edit `meta.configChanges` there by hand for any compose or Docker Desktop change.

Experiments are files `experiments/e<n>-*.mjs` exporting `plan(ctx)` and `run(ctx)`; `run.mjs` finds them by id.

Clean up: `docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml rm -sf load-01 ... load-10`, then `pnpm demo:reset` removes the perf drivers. `tests/perf/out/` is gitignored.

Unit tests: `node --test tests/perf/test/*.test.mjs`.
