# Whole-branch review 85f6180..31bfb36 (read-only)

## Critical

### C1. Admin live map never receives driver movement (batch envelope not handled)
- Sender: apps/realtime-gateway/src/server.js (admin timer, `send(ws, { type: 'batch', items })`; LocationUpdated is buffered into `client.buf`).
- Receiver: apps/web/src/shared/realtime/useRealtime.ts `ws.onmessage` passes the parsed frame straight to the handler; apps/web/src/admin/pages/LiveMapPage.tsx `onMessage` has no `case 'batch'`, and `RealtimeMessage` in types.ts has no `batch` member. `grep batch apps/web/src` finds nothing relevant.
- Scenario: admin opens the live map. The snapshot shows drivers once; every LocationUpdated (about 100/s with 300 bots) is dropped. Markers freeze. The 300-bot demo is blind.
- Fix: in useRealtime, `if (msg.type === 'batch') msg.items.forEach(handler.current) else handler.current(msg)`, and add `batch` to the types. Or have the server send items unwrapped.

## Important

### I1. Real-browser driver stops sending GPS as soon as they accept an offer
- apps/web/src/driver/pages/DriverDashboardPage.tsx:16 is the only caller of `useDriverGps` (`useDriverGps(online && !driving)`). OfferModal does `navigate('/driver/active')` on accept, which unmounts the dashboard.
- Scenario: driver accepts, the page changes, pings stop. Customer map never gets DriverLocation. After 120 s `sweepDrivers` sees `sinceMs > GIVE_UP_LOST_MS` in phase ASSIGNED and requeues the order with DRIVER_LOST while the driver is on the way. Even in PICKED_UP phase the admin sees "lost".
- Fix: mount `useDriverGps(online)` in DriverLayout (the same place as OfferModal). `online` has to come from a store or from `getMyLocation`, not from dashboard state.

### I2. Bot gets permanently stuck after a requeue (dead-zone demo flow)
- apps/driver-bot/src/bot.js `#onMessage` resets only on `OrderStatusChanged ... to === 'CANCELLED'`. `#arrive` swallows every error and retries each tick.
- Scenario: dead-zone for more than 120 s (the contract allows up to 600 s). Dispatch requeues the order (ASSIGNED to SEARCHING_DRIVER) and frees the driver hash. The bot still has `phase='pickup'`. At arrival it calls driver-status and gets 403 NOT_YOUR_ORDER (`driver_id` is null) on every tick, forever. It also ignores new offers because `phase !== 'idle'`. One bot per dead-zone is lost until the container restarts. The same happens on FAILED or on a new assignee.
- Fix: reset on any OrderStatusChanged for `this.order` whose `to` is not ASSIGNED, PICKED_UP or DELIVERED. In `#arrive`, reset to idle on status 403 or 409.

### I3. Seeded legacy orders stay non-terminal forever
- scripts/demo/data/v1/orders.json: 10 SEARCHING_DRIVER, 20 ASSIGNED and 20 PICKED_UP orders with no city_id, no pickup and no driver_id.
- `intake.reconcile()` enqueues the SEARCHING ones. `processJob` then hits `!job.cityId` and does `queue.remove` (orphan). The order is never failed, and reconcile re-enqueues it on every restart. The ASSIGNED and PICKED_UP seeds have no driver hash, so no sweeper ever touches them. They sit in the DB as active, and in admin lists.
- Fix: seed those rows as DELIVERED or CANCELLED. Or have an orphan job call `order.fail` (fenced) for SEARCHING orders.

### I4. Seed data the branch depends on is not committed
- Committed: `scripts/demo/data/v1/sim-accounts.json` (360 drivers, 50 customers). Not committed (` M` in the working tree): `users.json` (the 410 `is_simulated` bots, for example bot-dn-001 is only in the working copy), `addresses.json` (lat/lng/city_id), `restaurants.json` (city_id), `orders.json`.
- A clone of the pushed branch has bot accounts that don't exist in the DB (login 401) and addresses without coordinates (checkout returns 400 ADDRESS_NEEDS_LOCATION). Check how the seed is loaded: `git show 31bfb36:scripts/demo/data/v1/users.json | grep -c bot-dn-001` returns 0.
- Fix: commit the regenerated v1 JSON files, or run `generate-realistic-data.js` in the seed step.

### I5. Login rate limit versus bot start rate
- apps/gateway/src/app.js: `/api/v1/auth` limit 400 per minute per IP (`AUTH_RATE_LIMIT_MAX`). All bots share the driver-bot container IP. apps/driver-bot/src/fleet.js starts a bot every 50 ms (1200/min); burst customers also log in each time.
- Scenario: `set-count` of more than 400 (the contract allows 600) gives 429 on login. `bot.start()` throws, `Fleet#startLater` only logs, and the dead bot stays in `running`. `count()` is wrong and it is never retried. Default peak (240 bots back after peak-end, plus the 150 customer logins in the same minute) reaches about 390.
- Fix: exempt the sim IP or raise the limit in compose (for example 3000). Retry or drop a bot on start failure. Or reuse tokens in the burst.

### I6. GET /api/v1/delivery/order/:orderId is open to any authenticated user (already in the ledger)
- apps/order-service/src/modules/delivery/routes/delivery.routes.js:`router.get('/order/:orderId', authenticate, ...)` has no ownership check. Controller `getDeliveryByOrder` returns customerName, phone, address and restaurant data.
- Scenario: any logged-in customer or driver who knows (or enumerates) an order UUID reads another customer's PII.
- Fix: load the order via `orderService.getOrderDetail(orderId, null)` and allow only `userId`, `driverId`, or admin. The same check is already in order.controller.

## Minor

- M1. apps/dispatch-service/src/intake.js: `ASSIGNED` or terminal events do `queue.remove` with no status check. An old ASSIGNED event consumed late by the other dispatcher (competing consumers, nack redelivery, outbox poll about 1 s) can delete the new job that `requeueAssigned` just created after a quick release. The order stays SEARCHING_DRIVER with no job until the next dispatcher restart. Fix: before removing on ASSIGNED, `getOrder` and remove only if `status !== 'SEARCHING_DRIVER'`.
- M2. offers.js `accept`: the assign call has a 5 s timeout. If the assign commits but the response is lost, the catch frees the driver and parks the job. The order is ASSIGNED to driver A in the DB, but A is AVAILABLE and can be offered a second order. Rare. Fix: on a non-409 error, `getOrder` and check `driverId` before freeing.
- M3. A crash between `hset BUSY` and `order.assign` (kill-dispatcher demo) leaves the driver BUSY with a stale orderId. Only `sweepAssignedTimeout` frees them, after 15 min (requeue returns 409 and then frees). Fix: in `sweepDrivers`, if phase is ASSIGNED and the order is SEARCHING, free the driver.
- M4. sweepers.js iterates `cities.enabled()` only. If a city is switched off while it has BUSY drivers or stuck orders, nothing sweeps them. A stale `phase` (PICKED_UP event missed) can free a driver mid-delivery through `requeueAssigned` 409.
- M5. matcher.js uses `GEOSEARCH ... COUNT 50`. With many BUSY drivers near the pickup, the 50 nearest are all ineligible although free drivers sit just beyond. The order can end FAILED after 120 s with idle drivers around.
- M6. docker-compose: web serves on `:80`, but the gateway `ALLOWED_ORIGINS` defaults to `http://localhost:8080` only (not added by this branch). A browser at `http://localhost` is CORS-blocked by the gateway. Realtime already allows both. Add `http://localhost` to the gateway default or set it in `.env`.
- M7. location-service `ingest` read-check-write on `gf:drv.ts` is not atomic. Two concurrent batches from one driver can let an older point win (2 pings/s limit makes this rare). `ts` is the client clock, so a browser more than 30 s behind is never "present".
- M8. order-service `flagStuck` returns 409 for a non-PICKED_UP order. `sweepStuck` then does `srem` and rethrows, so a stale PICKED_UP phase retries every 30 s forever (log noise only).

## Checked, found clean

- Seams (read both sides): web live.api.ts paths and shapes vs gateway routes (`/rides`, `/location`, `/dispatch`, `/admin/live`, `/admin/orders`, `/orders/:id/driver-status`); gateway to dispatch uses the `dispatch` network alias on both instances (state is in Redis, so any instance can answer).
- OrderStatusChanged: exchange `foodiego.orders.events`, routing key = event type, schema fields (`toState`, `driverId`, `cityId`, `dropoffLat/Lng`) match what intake reads. The intake queue name and binding are correct.
- order-client routes vs internal.routes.js (assign, fail, requeue, flag-stuck, searching, GET order): paths, body names and error codes (409 `STALE_FENCING_TOKEN`) agree. `getInternalOrder` has every field `jobFromOrder` and the realtime gateway use (`userId`, `pickup`, `deliveryFee`, `total`, `paymentMethod`).
- Redis keys and channels in `@foodiego/realtime` match the contract. Location writes `lat,lng,cityId,ts` and toggles status only when no orderId; dispatch writes `status,orderId,phase,phaseAtMs`. Location publishes DriverLocation to the order channel from `gf:drv.orderId`.
- realtime-gateway: subprotocol auth, 4401/4403, customer ownership via `userId`, heartbeat key slicing. driver-bot: all HTTP paths, WS subprotocol, ctl channel commands match dispatch demo.js.
- Migration 020 columns vs SQL: orders (`service_type, city_id, pickup_*, dropoff_*, distance_m, surge_multiplier, driver_id, dispatch_fencing_token, stuck, search_started_at`), addresses, restaurants, users `is_simulated`, `driver_trail`, `chat_review.reviews` (`target_type, driver_id`, unique `(order_id, target_type)`), and the demo seeder column order, all match.
- Concurrency: accept versus expire versus revoke are serialized by the single `take.lua` key (one consumer; loser gets 404, 410 or 403). Offer creation is exclusive (`offer.lua`). Driver lock TTL 20 s is above offer life 15 s plus sweep delay, and is released only when owned. `accept` sets BUSY before unlocking. Matcher re-checks status under the lock. Fencing is checked under the order row lock with `>=`. Lease claim is atomic and reclaim is correct. A dead dispatcher's jobs return in about 2 s.
- Money: cash orders never emit PaymentRequested (only emitted when not cash) and never RefundPaymentCommand (reconcile requires `payment_status='AUTHORIZED'`; cash and RIDE are `COD_PENDING`). CashCollected is emitted once, inside `changeOrderStatus` on the PICKED_UP to DELIVERED edge (the state machine blocks repeats; `driverStatus` replay returns early); consumer is idempotent on `cash:<orderId>`. RIDE fare = delivery_fee = total; FOOD fare = delivery fee, cash = total.
- Authorization: driverStatus, accept, decline, release, ride quote/create/cancel, `/internal` (timingSafeEqual) all take identity from the JWT or hash, not the body. order.controller driver access uses `driverId`.
- Docker: every new service has a Dockerfile that copies packages and apps; `@foodiego/geo` data files ship in `packages/geo/data`; package.json deps cover imports (ioredis, jsonwebtoken, ws, pg); cities.json is bind-mounted rw for `setEnabled`; env names in code match compose (`INTERNAL_SERVICE_TOKEN`, `ORDER_SERVICE_URL`, `CITIES_FILE`, `DISPATCH_SERVICE_URL`, `LOCATION_SERVICE_URL`, `SIM_*`, `BOTS_*`, `REALTIME_URL`). Web gets `VITE_*` as build args.
- chat-review: ride review target, `serviceType` flow, and chat-review GET `/reviews/driver/:id` match order-service output; web sends no `target`, which the server infers.

## Not reached or only skimmed

- Grafana dashboards and Prometheus scrape config (targets and metric names vs what dispatch, location and order-service export).
- surge.js, metrics.js and `LiveMap.tsx` internals; Checkout/AddressForm web pages beyond the quote call; TestDrivePanel.
- Behavior of the real outbox poller (dispatcher.worker.js) and payment-service tests; I read the consumer only.
- No test or stack run (read-only task).
