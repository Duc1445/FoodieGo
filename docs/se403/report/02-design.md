# Section 2. Milestone 2: Architecture Design, Tactics, Comparisons and Views

This section describes one system: FoodieGo with its live delivery and ride features. The transactional core (gateway, identity, restaurant, order, inventory, payment, chat-review) was already running. We added four runtime containers next to it: `location-service` (port 3007), two copies of `dispatch-service` (port 3008) and `realtime-gateway` (port 3009). A load tool, `driver-bot`, drives simulated drivers for the experiments. Everything below is taken from the code in this repository.

## 2.1 Architectural tactics per ASR

For every architecturally significant requirement (ASR-1 to ASR-5) and for QA-05 and QA-07, we compared two or three tactics from Bass, Clements and Kazman. For each chosen tactic we also wrote down which other quality it hurts.

| ASR / QA | Candidate tactics (Bass et al.) | Chosen tactic and where it lives | Rationale | Negative impact on other QAs |
|---|---|---|---|---|
| QA-01 (H,H) ASR-1 Performance | 1. Maintain multiple copies of data (Redis GEO) 2. Introduce concurrency (two dispatchers) 3. Bound queue sizes (city radius) | Redis GEO plus two dispatcher instances. `GEOSEARCH` by radius, nearest first, at most 50 candidates. Each dispatcher claims at most 6 jobs every 200 ms. | Running Haversine over thousands of drivers in PostgreSQL during a burst cannot meet 10 s. Redis keeps the index in memory, so a radius query is far cheaper than a PostgreSQL scan. | Consistency and complexity. Two dispatchers can race for one order (QA-03). A position can be up to one ping old. |
| QA-02 (H,H) ASR-2 Reliability | 1. State resynchronization (buffered client replay) 2. Longer timeout margin (grace window) 3. Roll back at once | State resynchronization plus a grace window. The driver app queues failed pings and sends them as one batch of up to 200. `dispatch-service` keeps a PICKED_UP trip when the driver is silent, and alerts the customer only after 120 s (`GIVE_UP_LOST_MS`). | Cancelling a trip on a 45 s cellular drop would throw away valid deliveries. | Staleness. A really abandoned trip stays open until the 1-hour stuck sweep flags it for an admin. |
| QA-03 (H,H) and QA-08 (M,H) ASR-3 Reliability and fault tolerance | 1. Pessimistic row lock in PostgreSQL 2. Lease plus heartbeat plus fencing token 3. One leader dispatcher | Lease plus fencing token (ADR-008). Jobs sit in a Redis queue with a 2 s lease. A reclaim sweep runs every 500 ms. Each offer takes a new number from `INCR gf:fencing`. `order-service` rejects any write whose token is not newer than the stored `dispatch_fencing_token` (409 `STALE_FENCING_TOKEN`). | One leader fails QA-08. A row lock in the shared database would tie hot matching to the order tables. The fenced write is checked under the order row lock, so a stalled dispatcher cannot overwrite a newer decision. | Extra round trips (one `INCR`, one HTTP call to `order-service` per assignment) and more sweeper code. |
| QA-04 (H,H) ASR-4 Scalability and modifiability | 1. Parameterize in config (`cities.json`) 2. Split module per city 3. Fork the code per city | Parameterize. `config/cities.json` holds bounding box, fares, surge threshold, search radii, offer and search timeouts. Redis keys carry the city (`gf:geo:<city>`). Services reload the file when its modification time changes. | A fork per city drifts. One file lets us switch Hue on without touching code. | A bad edit to the file can disable a city. We rely on the validation in `loadCities` and on review of the file. |
| QA-06 (H,H) ASR-5 Performance | 1. Drop stale events (latest position wins) 2. Add resources 3. Batch and fan out through pub/sub | Latest position wins plus batching. `location-service` overwrites one hash per driver and drops late or impossible pings. `realtime-gateway` sends each admin socket one `batch` frame every 100 ms. | Pushing every point as its own frame creates head-of-line lag. Overwriting keeps memory constant. | Intermediate points are not drawn. The trail table keeps only one sample per 15 s per driver on a trip. |
| QA-05 (H,M) Availability | 1. Degrade and isolate (bulkhead) 2. Circuit breaker and timeout at the gateway 3. Replicate chat | Bulkhead plus circuit breaker. `chat-review-service` runs as its own container on port 3006. The gateway calls it with an 800 ms deadline. After 3 failures the breaker opens for 5 s and answers 503 `CHAT_DEGRADED`. | Chat and reviews are not needed to check out or to dispatch. | Users lose in-app chat while the breaker is open. |
| QA-07 (H,M) Security | 1. Authenticate and authorize by role 2. Validate input and verify signatures 3. Keep an audit trail | JWT with role checks, a role-aware transition matrix, an `x-internal-token` for service-to-service calls (compared with `timingSafeEqual`), and an HMAC-SHA256 webhook check with a 300 s clock window in `payment-service`. | Closes risk R8 and refuses a transition when the actor's role is not allowed for that edge. | Extra work on each request and a secret to rotate. Compose still ships dev defaults, so production mode refuses to start with them. |

## 2.2 Overall architectural style selection and realism check

### 2.2.1 Three-way style comparison

| Criterion / ASR | Option A: extended modular monolith | Option B: pure choreography microservices (full rewrite with Kafka) | Option C: hybrid event-driven microservices (chosen) |
|---|---|---|---|
| QA-01 (800 orders in 5 min, match within 10 s) | Weak. One event loop shares CPU between checkout, menus, GPS ingestion and matching. | Strong. Each part scales alone, but Kafka plus KRaft and a schema registry is heavy for a small pilot. | Strong. The transactional core keeps checkout and inventory. Dispatch runs as separate copies that scale by adding instances. |
| QA-03 and QA-08 (failover within 10 s, no double assignment) | Poor. A restart drops all active matching, and scaling needs app-wide locks. | Strong in principle. Consumer-group rebalances can pass 10 s unless tuned. | Strong. Two stateless `dispatch-service` copies share one Redis queue. A 2 s lease and a 500 ms reclaim sweep hand a dead copy's jobs to the survivor. |
| QA-04 (Hue in one day) | Moderate. Config is possible, but all cities ship in one deployment. | Strong, with high setup cost per city. | Strong. City-keyed Redis data plus `config/cities.json`. Hue is already in the file with `enabled` set to false. |
| QA-05 (chat failure isolated, 99.9% ordering) | Weak. A chat crash takes the whole process down. | Strong. Full process isolation. | Strong. `chat-review-service` is a separate container behind a circuit breaker. |
| QA-06 (1,000 pings/s, map within 2 s) | Weak. GPS traffic starves HTTP threads for orders. | Strong, with Kafka and stream consumers. | Strong. A separate mobility path: `location-service` to Redis GEO and pub/sub to `realtime-gateway`. |
| Delivery realism for 3 people in 15 weeks | High at first, then fails the ASRs under load. | Unrealistic. A rewrite plus a Kafka cluster invites a distributed monolith. | Best. We reuse the running core and add three focused services, a bot and shared packages. |

### 2.2.2 Team size and schedule realism, with a devil's advocate

Is a hybrid of microservices realistic for three people covering five roles in 15 weeks? Yes, because we extend what already runs instead of rewriting it. The order, inventory, payment, identity, restaurant and gateway services stay as they are. We added only the services that mobility needs: location, dispatch and realtime. Chat and reviews are isolated in their own container.

Devil's advocate: "Running RabbitMQ for orders and Redis for mobility adds operations work for three people. Why not send GPS pings through RabbitMQ too?"

Our answer: 1,000 pings a second is 86.4 million messages a day. Sending them through disk-backed durable queues next to payment and inventory events risks head-of-line delay. If GPS bursts slow acknowledgements, checkout sagas stall. Redis is already in the stack, so GEO, sorted sets and pub/sub cost no new product. They also keep short-lived position data apart from the order saga (ADR-002, superseded and tightened by ADR-009).

## 2.3 Core technical comparisons

### 2.3.1 Event broker by event class (ADR-002 and ADR-009)

| Dimension | Apache Kafka | RabbitMQ 3 (already in FoodieGo) | Redis 7 pub/sub and sorted sets (already in FoodieGo) |
|---|---|---|---|
| Throughput and latency | Very high (over 100k msg/s), sequential disk append | Moderate (10k to 30k msg/s), per-message acks and routing | Very low latency in memory, sustains 1,000+ msg/s easily |
| Delivery semantics | At least once with offsets and a replayable log | At least once, retry queues, dead-letter queues, replay CLI | Pub/sub is fire and forget. Sorted sets and Lua scripts give us a queue we control |
| Operational footprint | Heavy. Extra cluster beyond our stack | Already deployed | Already deployed |
| Role in FoodieGo | Rejected for a three-person pilot | Transactional plane: `OrderCreated`, `OrderStatusChanged`, inventory and payment events, `CashCollected`. Outbox on the sender, inbox on the receiver. | Mobility plane: `LocationUpdated`, `DriverLocation`, `DispatchOffer`, `OfferRevoked`, `SurgeUpdated`, `DriverConnectionLost`, `OrderStuck`. Also the dispatch job queue, leases and offers. |

Delivery rule. On the transactional plane, events are at least once with a transactional outbox. Duplicates are ignored by the consumer. On the mobility plane, a missed pub/sub frame is not replayed. `order-service` stays the only writer of order state, so a client that reconnects can read the true state from it. `dispatch-service` reads `OrderStatusChanged` from RabbitMQ on one shared queue (`foodiego.queue.DispatchIntake`). Both copies consume from it as competing consumers. Its writes are idempotent, so it skips the database inbox.

### 2.3.2 Geospatial index (ADR-003)

| Criterion | Redis GEO with a key per city (chosen) | PostGIS (`ST_DWithin`, GiST) | Own geohash or H3 grid in app memory |
|---|---|---|---|
| Write throughput at 1,000 updates/s | `GEOADD` in RAM | Index churn and dead tuples in the shared PostgreSQL | Fast in process, but two dispatchers cannot share it without a sync protocol |
| Radius query (2, 5, 8 km) | `GEOSEARCH ... BYRADIUS ... ASC COUNT 50` | Accurate, slower under database contention | Needs custom neighbour handling at cell edges |
| Many cities (Da Nang, Hue) | Native key per city: `gf:geo:danang`, `gf:geo:hue` | Needs partitioning or a `city_id` filter everywhere | Needs state replication across copies |
| Verdict | Accepted. No new database product, shared by both dispatchers | Rejected for hot GPS | Rejected. The surge ratio is computed from queue and driver counts per city instead |

### 2.3.3 Real-time client channel (ADR-004)

| Criterion | Polling (FoodieGo before) | Server-Sent Events | WebSocket with Redis pub/sub behind it (chosen) |
|---|---|---|---|
| Direction | Client to server only, heavy headers | Server to client only. The driver still needs HTTP for pings | Full duplex on `/ws`. Drivers still send pings over HTTP, which is simpler to rate-limit |
| Map latency (QA-06) | Poor (1 to 5 s poll gap) | Good | Good. Measured in section 5 against the 2,000 ms target |
| Scaling over several nodes | Stateless | Needs sticky sessions or pub/sub | Each node subscribes to Redis channels, so any node can serve any room |
| Reconnect | Next poll | Browser reconnects with `Last-Event-ID` | Client retries with backoff of 1, 2, 4, 8 and 15 s. Codes 4401 and 4403 stop the retries because auth errors do not fix themselves |

Authentication on the WebSocket. The token travels in the `Sec-WebSocket-Protocol` header, never in the URL. The gateway checks the origin and the HS256 JWT. An admin may join a city channel. A driver gets only their own channel. A customer gets only the channel of an order they own. A wrong request is closed with 4400 (missing parameter) or 4403 (forbidden).

## 2.4 Order and ride state machine

![Order and ride lifecycle: CREATED, SEARCHING_DRIVER, ASSIGNED, PICKED_UP, then DELIVERED, CANCELLED or FAILED, with role guards and timeouts.](../figures/state-machine.png)

Food orders and motorbike rides share one state machine. The edge table and the allowed roles live in `packages/platform-sdk/src/order-status.js`. `order-service` checks every change against it. A wrong edge returns 409 `INVALID_TRANSITION`. A wrong role returns 403 `FORBIDDEN_ROLE`. The table also fixes the old risks R1 (undefined RESERVED state), R2 (CREATED to FAILED forbidden) and R6 (event name mismatch). For food, the restaurant accepts before the driver search starts. A ride goes to SEARCHING_DRIVER right after it is created.

| Current state | Trigger | Next state | Allowed actor (QA-07) | Timeout or grace | Side effects and compensation |
|---|---|---|---|---|---|
| (start) | `POST` order or ride (with idempotency key) | CREATED | customer with a valid JWT | none | Price and surge snapshot. Outbox row written in the same transaction. Cash on delivery (`COD_PENDING`) is the main payment path. |
| CREATED | Stock reserved, payment ready, restaurant accepts. Rides: created | SEARCHING_DRIVER | merchant (system for rides) | search limit 120 s (radius 2, 5, 8 km at 0, 40, 80 s) | Emits `OrderStatusChanged`. Dispatch enqueues a job. |
| CREATED | Reservation or payment fails, or the order sits in CREATED for 30 minutes | FAILED | system | 30 min saga timeout (stock is held 35 min) | Stock released and payment refunded. |
| CREATED | Customer cancels or restaurant rejects before accepting | CANCELLED | customer, merchant, admin | none | Stock released, refund if needed. A customer cancel after acceptance gets 409 `MERCHANT_ALREADY_ACCEPTED`. |
| SEARCHING_DRIVER | Driver accepts the offer and the fenced write is newest | ASSIGNED | dispatcher (carries the fencing token) | 15 min assigned limit | Stores `driver_id` and `dispatch_fencing_token`. Emits `OrderStatusChanged`. |
| SEARCHING_DRIVER | 120 s with no driver, or no city for the order | FAILED | dispatcher (fenced) | 120 s | Order failed with a reason. Compensation for stock and payment follows. |
| SEARCHING_DRIVER | Customer or admin cancels (ride: customer too) | CANCELLED | customer, admin, system | none | The job and any live offer are removed. The driver is told `OfferRevoked`. |
| ASSIGNED | Driver confirms pickup | PICKED_UP | driver | 1 h trip limit | Trip tracking continues. |
| ASSIGNED | Driver releases, driver silent over 120 s, or 15 min passed | SEARCHING_DRIVER | driver or dispatcher | 120 s silence, 15 min limit | Driver freed, fencing token raised, job enqueued again with that driver on the decline list. |
| PICKED_UP | Driver silent (for example a 45 s signal drop, QA-02) | PICKED_UP (kept) | system | 120 s grace (`DRIVER_OFFLINE_GRACE_MS`) | Trip stays. The driver app replays its queued pings as one batch on reconnect. After 120 s the customer is told. |
| PICKED_UP | Driver marks delivery done | DELIVERED | driver | 1 h | For cash orders `order-service` emits `CashCollected`, and `payment-service` records the payment. |
| PICKED_UP | Admin aborts, or no resolution in 1 h | CANCELLED or FAILED | admin, system | 1 h | After 1 h the order is flagged `stuck`. An admin settles it by hand. |

## 2.5 Architecture views and legends

All diagrams use one legend:

- Solid grey arrow: synchronous HTTP or WebSocket call.
- Solid blue arrow: data access (PostgreSQL SQL, or Redis commands such as `GEOADD`, `GEOSEARCH` and the Lua scripts).
- Dashed orange arrow: asynchronous events (RabbitMQ, or Redis pub/sub).

### 2.5.1 View inventory and narratives

1. C4 Level 1, system context (`c4-l1-context.png`). FoodieGo serves four kinds of people (customer, driver, restaurant, operations admin). Outside systems are map tiles for the live map and a payment provider. Cash on delivery is the main path. VNPay is not implemented, so the payment provider is shown as a mock gateway that sends signed webhooks.
2. C4 Level 2, containers (`c4-l2-container.png`). The web SPA (nginx, on port 8080 locally and port 80 in the base compose file) talks to the API gateway (3000). The gateway routes to identity (3001), restaurant (3002), order (3003), payment (3005), chat-review (3006), location (3007) and dispatch (3008, reached by the alias `dispatch`). Inventory (3004) is reached through events. The browser also opens a WebSocket straight to `realtime-gateway` (3009). PostgreSQL 15, RabbitMQ 3 and Redis 7 are shared infrastructure. `driver-bot` is a test tool that logs in as drivers.
3. C4 Level 3, components of dispatch-service (`c4-l3-dispatch.png`). Figure 5 shows ten numbered parts inside the service: 1. order consumer (RabbitMQ intake), 2. leased queue (Redis sorted set and Lua scripts), 3. reclaim sweep, 4. matcher (GEO search and driver lock), 5. HTTP API for drivers and admins, 6. offers (fencing counter, accept, decline, expiry), 7. sweepers (silent driver, stuck trip), 8. order client (fenced assignment call to order-service), 9. surge calculator, and 10. metrics and heartbeat. Around the box it shows RabbitMQ, Redis, the driver and admin clients, realtime-gateway, order-service, Prometheus and `config/cities.json`, which the service reads for city settings.
4. Deployment view (`deployment.png`). One Docker Compose network, `foodiego-net`. The demo stack runs 21 long-running containers (24 compose services, counting the one-shot migration runner and the optional SonarQube pair). Both dispatch copies use the same image and the same Redis. Prometheus, Grafana, Loki, Promtail and Tempo observe the stack.
5. Sequence 1: matching, offer and fenced assignment (`seq-matching-offer.png`). Traces QA-01, QA-03 and QA-08. See section 2.6.
6. Sequence 2: GPS stream, live map and signal drop (`seq-gps-realtime.png`). Traces QA-06 and QA-02. See section 2.6.
7. State machine (`state-machine.png`). The table in section 2.4 as a diagram.
8. Utility tree. It is in section 1, because the quality scenarios come from there.

### 2.5.2 Protocol and failure-path verification

We picked arrows from the container and sequence diagrams and checked protocol, timing style and failure behaviour for each.

- `order-service` to RabbitMQ (`OrderStatusChanged`). Asynchronous AMQP. The event is written to an outbox table in the same transaction as the state change. A worker polls for new rows every second when idle. If RabbitMQ is down, the rows wait and are sent when it returns. No order is lost.
- RabbitMQ to `dispatch-service` (`DispatchIntake` queue). Asynchronous. Both copies compete for messages. If handling fails, the message is nacked and requeued after 2 s. If both copies are down, a startup reconcile calls `GET /internal/dispatch/searching` on `order-service` and enqueues every order still searching. Enqueue is idempotent.
- `dispatch-service` to `order-service` (`/internal/orders/:id/assign`). Synchronous HTTP with `x-internal-token` and a 5 s timeout. A 409 means the order moved on or the fencing token is stale. The dispatcher frees the driver, tells the driver `OfferRevoked` and drops the job. Any other failure parks the job to retry in 2 s and returns 502 to the driver.
- API gateway to `chat-review-service`. Synchronous HTTP with an 800 ms deadline and a circuit breaker. If 3006 is down, the gateway answers 503 `CHAT_DEGRADED` after three failures. Checkout and dispatch do not use this path.
- `location-service` to Redis (`GEOADD`). Synchronous Redis command. If Redis is down the request fails and the driver app queues the ping. It sends the queue as one batch of up to 200 points on the next success.
- Redis pub/sub to `realtime-gateway` to browser. Asynchronous push with no replay. If the socket drops, the client reconnects with backoff and reads current state from the API.

## 2.6 Architecture diagrams

![C4 Level 1: FoodieGo with its four user roles, a map tile provider and a payment provider.](../figures/c4-l1-context.png)

![C4 Level 2: containers of FoodieGo, with the live services location-service, dispatch-service (two copies) and realtime-gateway next to the transactional core.](../figures/c4-l2-container.png)

![C4 Level 3: components inside dispatch-service.](../figures/c4-l3-dispatch.png)

![Deployment view: the Docker Compose stack on one network with PostgreSQL, RabbitMQ, Redis and the observability tools.](../figures/deployment.png)

### 2.6.1 Matching, offer and fenced assignment

![Sequence 1: a searching order is queued, leased, matched, offered and assigned, with a second dispatcher rejected by the fencing token.](../figures/seq-matching-offer.png)

The flow, step by step:

1. The restaurant accepts. `order-service` moves the order to SEARCHING_DRIVER and publishes `OrderStatusChanged` through the outbox.
2. One dispatcher takes the message from the shared queue. It calls `order-service` for the order and runs the `enqueue` script. The job is a Redis hash plus an entry in the pending sorted set. A second enqueue changes nothing.
3. Every 200 ms each dispatcher runs the `claim` script. It moves up to 6 due jobs from pending to leases with a 2 s lease and stamps its instance name. Two dispatchers can never get the same job.
4. For each job the matcher picks a radius from the job's age: 2 km, 5 km after 40 s, 8 km after 80 s. It searches Redis GEO. It skips drivers on the job's decline list, drivers who are not AVAILABLE, and drivers whose last ping is over 30 s old. It then locks the driver with `SET NX` for 20 s and checks the status again under the lock.
5. The offer manager takes the next fencing token with `INCR`. The `offer` script refuses a second live offer for the same order. The driver sees `DispatchOffer` through `realtime-gateway`. The offer lasts 15 s. While it is live, the job lease is renewed on every tick.
6. If the driver does nothing for 15 s, the expiry loop (every 500 ms) removes the offer, adds the driver to the decline list, and the job returns to pending at once. A decline does the same.
7. On accept, the `take` script claims the offer for that driver exactly once. The dispatcher marks the driver BUSY and calls `order-service` with the fencing token. `order-service` locks the order row and compares tokens. A token that is not newer gets 409 `STALE_FENCING_TOKEN`. The write that wins changes the state to ASSIGNED and emits an event.
8. If 120 s pass with no driver, the dispatcher fails the order with the same fenced call.

If a dispatcher dies, its leases are not renewed. Within 2 s they lapse. The reclaim sweep on the surviving copy runs every 500 ms and puts those jobs back as pending. The worker loop claims them within another 200 ms. By design the takeover needs about 2.7 s, against the 10 s target for QA-08. Section 5 reports the measured value.

### 2.6.2 GPS stream, live map and signal drop

![Sequence 2: driver pings pass validation in location-service, update Redis, and reach the admin map and the customer through realtime-gateway.](../figures/seq-gps-realtime.png)

1. The driver app sends a ping every 3 s to `POST /api/v1/location/ping`. A driver may call at most 2 times per second. A third call in the same second gets 429.
2. A request may hold a batch of up to 200 points. More than that gets 400. The service sorts points oldest first. The driver id always comes from the JWT.
3. Each point is checked in order. Latitude and longitude must be numbers. The timestamp must not be more than 60 s in the future. The point must be inside an enabled city. A point not newer than the stored one never moves the position. Speed from the last point must not exceed 120 km/h. A bad point counts as dropped. A good point counts as accepted.
4. An accepted point does `GEOADD`, updates the driver hash, and publishes `LocationUpdated` on the city channel. If the driver has an order, it also publishes `DriverLocation` on the order channel.
5. While a driver is on a trip, one point per 15 s is written to `driver_trail`. Rows older than 30 days are deleted once a day.
6. `realtime-gateway` subscribes to the channels its clients need. Admin sockets get `LocationUpdated` points in a buffer and receive them as one `batch` frame every 100 ms. Customers get `DriverLocation` for their own order directly.
7. A sweeper in `dispatch-service` runs every 5 s. If a BUSY driver has been silent for over 10 s, it publishes `DriverConnectionLost`. After 120 s in ASSIGNED the order goes back to SEARCHING_DRIVER. In PICKED_UP the trip is kept. After 120 s the customer is told. The driver app keeps sending queued pings once the signal returns, and location-service accepts them in order.

## 2.7 Code-to-architecture mapping

Every path below exists in the repository.

| Building block | Path | Responsibility |
|---|---|---|
| Web SPA | `apps/web/src` | React app for customer, driver, merchant and admin. Served by nginx (`apps/web/nginx.conf`) on port 8080 locally. |
| Web realtime client | `apps/web/src/shared/realtime/useRealtime.ts` | WebSocket with bearer sub-protocol, backoff reconnect, unpacks `batch` frames. |
| Web driver GPS | `apps/web/src/driver/hooks/useDriverGps.ts` | Sends the position every 3 s and replays failed sends as one batch. |
| API gateway | `apps/gateway/src/app.js` | Single entry (3000): JWT, CORS, rate limit, proxy to services. |
| Chat circuit breaker | `apps/gateway/src/chat-breaker.js` | 800 ms deadline, opens after 3 failures, 503 `CHAT_DEGRADED`. |
| Identity service | `apps/identity-service/src/index.js` | Accounts, login and tokens (3001). |
| Restaurant service | `apps/restaurant-service/src/index.js` | Restaurants, menus and the merchant side (3002). |
| Order service: order logic | `apps/order-service/src/modules/order/services/order.service.js` | Status changes under a row lock, fenced dispatch writes, `CashCollected`. |
| Order service: internal API | `apps/order-service/src/routes/internal.routes.js` | `assign`, `fail`, `requeue`, `flag-stuck`, guarded by `x-internal-token`. |
| Order service: state machine | `apps/order-service/src/modules/checkout/state/order.state.js` | Wraps the transition check for an order. |
| Transition matrix | `packages/platform-sdk/src/order-status.js` | Allowed edges, roles and state timeouts. |
| Order outbox worker | `apps/order-service/src/workers/dispatcher.worker.js` | Sends outbox rows to RabbitMQ. |
| Saga timeout | `apps/order-service/src/workers/saga-timeout.worker.js` | Fails orders left in CREATED for 30 minutes. |
| Ride module | `apps/order-service/src/modules/ride/ride.service.js` | Creates motorbike rides with a surge snapshot. |
| Inventory service | `apps/inventory-service/src/index.js` | Reserves and releases stock (3004). |
| Payment service: cash | `apps/payment-service/src/workers/cash-collected.consumer.js` | Records cash on delivery after `CashCollected`. |
| Payment service: webhook | `apps/payment-service/src/domain/webhook-signature.js` | HMAC-SHA256 check with a 300 s window. |
| Chat and review service | `apps/chat-review-service/src/app.ts` | Chat, ride chat and driver reviews (3006). |
| Location service: ingest | `apps/location-service/src/ingest.js` | Validates each ping, updates GEO and the driver hash, publishes. |
| Location service: API | `apps/location-service/src/app.js` | Ping, online, offline and route endpoints (3007), 2 requests per second per driver. |
| Location service: trail | `apps/location-service/src/trail.js` | One sample per 15 s per driver on a trip, 30-day purge. |
| Dispatch: queue | `apps/dispatch-service/src/queue.js` | Job queue on Redis with a 2 s lease and the reclaim call. |
| Dispatch: Lua scripts | `apps/dispatch-service/src/lua/claim.lua` | Atomic claim (the other seven scripts sit beside it: `enqueue`, `reclaim`, `offer`, `take`, `park`, `free`, `unlock`). |
| Dispatch: reclaim script | `apps/dispatch-service/src/lua/reclaim.lua` | Moves jobs with an expired lease back to pending. |
| Dispatch: matcher | `apps/dispatch-service/src/matcher.js` | Radius by job age, GEO search, driver lock, the 200 ms worker. |
| Dispatch: offers | `apps/dispatch-service/src/offers.js` | 15 s offers, accept, decline, expiry, fencing token, requeue. |
| Dispatch: intake | `apps/dispatch-service/src/intake.js` | Reads `OrderStatusChanged` from RabbitMQ and reconciles at startup. |
| Dispatch: order client | `apps/dispatch-service/src/order-client.js` | Fenced HTTP calls to `order-service`. |
| Dispatch: surge | `apps/dispatch-service/src/surge.js` | Computes the multiplier every 3 s and publishes `SurgeUpdated`. |
| Dispatch: sweepers | `apps/dispatch-service/src/sweepers.js` | Silent driver, 15 min assigned limit, 1 h stuck trip. |
| Dispatch: loops | `apps/dispatch-service/src/index.js` | Wires everything and starts the loops: heartbeat 1 s, worker 200 ms, reclaim 500 ms, offers 500 ms. |
| Realtime gateway | `apps/realtime-gateway/src/server.js` | WebSocket auth, per-role channels, 100 ms batching, heartbeat ping, dispatcher status (3009). |
| Driver bot | `apps/driver-bot/src/bot.js` | One simulated driver: walks the road graph, pings every 3 s, accepts offers, buffers pings in a dead zone. |
| Driver bot fleet | `apps/driver-bot/src/fleet.js` | Starts and stops bots per city at a paced login rate. |
| City config | `config/cities.json` | Bounds, fares, surge limits, radii, timeouts. Da Nang on, Hue off. |
| Geo package | `packages/geo/src/cities.js` | Loads the city file, finds the city of a point, reloads on file change. |
| Surge formula | `packages/geo/src/surge.js` | Multiplier from searching and available counts. |
| Realtime package | `packages/realtime/src/index.js` | Redis key and channel names, `publish`, JWT guard, internal token check. |
| Event bus package | `packages/rabbit/src` | RabbitMQ adapter, event registry, outbox and retry support. |
| Database migration | `infrastructure/postgres/migrations/020_v2_live_dispatch.sql` | City and coordinate columns, `driver_trail`, driver review fields. |
| Deployment | `docker-compose.yml` | All containers and ports, environment settings. |
| Dispatch metrics | `apps/dispatch-service/src/metrics.js` | Offer, queue depth, surge and reclaim counters for Prometheus. |
