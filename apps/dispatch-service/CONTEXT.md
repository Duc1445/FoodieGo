# apps/dispatch-service

Matches orders to drivers. Runs as two instances (`INSTANCE_ID=dispatch-1|dispatch-2`) over one Redis.

- Intake: raw consume of `OrderStatusChanged` on the shared queue `foodiego.queue.DispatchIntake` (competing consumers, no Postgres inbox; Redis writes are idempotent).
- Queue: `gf:dispatch:pending` / `gf:dispatch:leases` (2 s lease, reclaimed every 500 ms, so a dead instance's jobs move in 2-3 s).
- Offers: one Lua script (`lua/take.lua`) consumes an offer for accept / decline / expire / revoke, so exactly one wins. Every write to order-service carries a fencing token (`INCR gf:fencing`).
- Driver invariant: `gf:lock:drv` NX at match time, `status=BUSY` is written before the lock is dropped, and the matcher re-checks status under the lock.
- Demo endpoints (`/api/v1/admin/live/demo/*`) exist only when `DEMO_MODE=true`.
