# Section 4. Milestone 3: Shortened ATAM Evaluation, Architecture v2 and R1–R10 Status

This section evaluates the architecture against the top quality-attribute scenarios, lists the risks we found, and says honestly which of the ten FoodieGo v1 risks (R1 to R10) are closed in the code. Evidence for each finding points to the experiments in Section 5 (E1 to E5) by name. The measured numbers live only in Section 5.

## 4.1 Sensitivity points and trade-off points

A sensitivity point (S) is a parameter or mechanism where a small change strongly moves one quality attribute. A trade-off point (T) is a decision that moves two or more quality attributes in opposite directions.

| ID | Type | What it is | Quality attributes touched |
|---|---|---|---|
| S1 | Sensitivity | The search radius schedule (2 km, then 5 km at 40 s, then 8 km at 80 s) and the surge grid decide how fast an order is matched and how often it is matched at all. | QA-01 |
| S2 | Sensitivity | How many location frames can queue between location-service and realtime-gateway decides the tail latency of the live map. | QA-06 |
| S3 | Sensitivity | The lease length (2 s) and the reclaim sweep interval (500 ms) decide how fast the surviving dispatch instance takes over after a crash. | QA-08 |
| S4 | Sensitivity | The dead-zone grace (120 s) decides whether a 45 s cellular blackout cancels a trip. | QA-02 |
| S5 | Sensitivity | The `cityId` taken from validated city boundaries at ingestion, in the Redis GEO key and in the dispatch filter decides whether two cities stay apart. | QA-04 |
| S6 | Sensitivity | How strictly `config/cities.json` is checked decides whether a bad city entry fails fast or corrupts live dispatch. Today the code checks only that a point lies inside a city boundary. | QA-04 |
| T1 | Trade-off | GPS freshness against history. Keeping every queued coordinate preserves the full path. Keeping only the newest coordinate per driver keeps the live map under 2,000 ms (ADR-009). Older pings still go to the trail but never overwrite the live position. | QA-06 against traceability |
| T2 | Trade-off | The 120 s dead-zone grace keeps trips alive through a 45 s blackout (QA-02). The same grace delays escalation when a driver really abandons a trip. | QA-02 against recovery speed |
| T3 | Trade-off | Putting surge caps, boundaries and radii into `config/cities.json` lets operations add Hue in one day (QA-04). It moves correctness checking from code review to a start-up check. | QA-04 against safety |
| T4 | Trade-off | One shared Redis keeps the pilot small. It gives up physical isolation between cities. Keys are prefixed by city, so moving Hue to its own Redis later is a connection-string change. | Cost against QA-04 isolation |
| T5 | Trade-off | A short lease (2 s) with a fast sweeper (500 ms) recovers from a crash in seconds. It costs extra Redis traffic, and a long pause in a healthy instance can lose its job to the other one. The fencing token makes that safe. | QA-08 against Redis load |

## 4.2 Shortened ATAM analysis of the top three scenario groups

### 4.2.1 Analysis 1: lunch peak and live GPS stream (QA-01, QA-06)

- Scenario. At 12:00, 800 orders arrive within 5 minutes while 3,000 drivers send one GPS ping every 3 seconds, about 1,000 pings per second.
- Design evaluated. Two lanes. RabbitMQ carries the order saga. Redis carries movement: GEO index, live position and pub/sub fan-out through realtime-gateway (ADR-002, ADR-003, ADR-009). Dispatch uses Redis GEO to find drivers in the current radius.
- Findings.
  - S1: the radius schedule and the surge grid control matching time and success rate.
  - S2: the amount of queued location data controls the tail latency of the map.
  - T1: freshness against history, resolved in favour of freshness. The newest ping wins. Older pings go to the trail.
  - RK-01 (High): if location frames queue behind a slow consumer, the map falls behind and offers to drivers are delayed.
  - NR-01: the Redis GEO index for 3,000 active drivers needs about 384 KB. Memory is not a concern.
- Evidence. See Section 5, E1 for ingest rate and map latency at 3,000 drivers. See Section 5, E2 for matching time under 800 orders while E1 keeps running.

### 4.2.2 Analysis 2: dispatcher race and crash failover (QA-03, QA-08)

- Scenario. Two dispatch instances work on the same pool of orders in SEARCHING_DRIVER. One is killed in the middle of the burst, and one may also stall for a long time and then wake up.
- Design evaluated. The first draft used one Redis lock with a fixed time-to-live (ADR-005). The v2 design uses a leased queue: a job is leased to one instance for 2 s, a sweeper every 500 ms returns expired leases to the queue, and every write to order-service carries a fencing token (ADR-008).
- Findings.
  - S3: lease length and sweep interval set the failover time.
  - S4: the dead-zone grace decides whether a blackout cancels a trip.
  - T2 and T5: grace and lease length each buy one quality at the price of another.
  - RK-02 (High): with a plain lock, a stalled instance can wake up after its lock expired and overwrite the assignment that the second instance made. Without a sweeper, jobs of a dead instance wait until the order expires.
  - RK-03 (Medium): a coarse timer without an explicit grace for PICKED_UP would cancel trips during a 45 s blackout, or leave them stuck.
  - NR-02: the single state machine in order-service, the only place that writes order status, rejects invalid role jumps (QA-07).
- Evidence. See Section 5, E3 for double assignment, reclaim time and final state of every order. See Section 5, E4 for the 45 s blackout and the replay of buffered pings.

### 4.2.3 Analysis 3: adding Hue by configuration, and isolating chat (QA-04, QA-05)

- Scenario. Operations turns on Hue in at most one day with no code change and no leak between cities. Separately, chat-review-service crashes while orders keep flowing.
- Design evaluated. Config-driven cities (ADR-006), Redis GEO keys per city (ADR-003), and a gateway route that keeps chat separate from ordering.
- Findings.
  - S5 and S6: key derivation and start-up validation decide isolation and safety.
  - T3 and T4: configuration against safety, shared Redis against isolation.
  - RK-04 (Medium): a bad entry in `config/cities.json`, such as overlapping boundaries, could mislead dispatch.
  - NR-03: a geo query inside Da Nang does not slow down when Hue is added, because each query touches only the key of its own city.
  - NR-04: chat-review-service is a separate container behind the gateway, so ordering stays available when it is down.
- Evidence. See Section 5, E4 for Hue turned on by configuration with no code change. E4 counted 1 cross-city leak, so the isolation target was Not met (Section 5.4.6). See Section 5, E5 for order success while chat-review-service is stopped.

## 4.3 Risk and non-risk register

| ID | Type | Severity | Description and trigger | Linked scenarios | Status in the merged system |
|---|---|---|---|---|---|
| RK-01 | Risk | High | A queue of location frames or a slow WebSocket client delays the map beyond 2,000 ms and delays driver offers. | QA-06, QA-01 | Addressed by design (ADR-009, supersedes ADR-002): latest-wins position per driver and separate lanes for movement and transactions. Measured in Section 5, E1: Not met. The stack did not accept 1,000 pings per second and did not reach 3,000 online drivers, so the design is not shown to hold at that load. |
| RK-02 | Risk | High | A plain Redis lock allows a stalled writer to overwrite a newer assignment, and a dead instance leaves orphaned jobs. | QA-03, QA-08 | Addressed by design (ADR-008, supersedes ADR-005): fencing token checked in order-service (row lock plus token comparison, stale token rejected with 409), 2 s lease, 500 ms sweeper. Measured in Section 5, E3: Not met. dispatch-2 reclaimed the work 251 ms after the kill and no order was assigned twice, but the orders settled in 63.9 s against a target of at most 60 s. |
| RK-03 | Risk | Medium | A 45 s cellular blackout after pickup cancels the trip or loses pings. | QA-02 | Addressed by design: 120 s grace on PICKED_UP, and the driver app and the bots keep a queue of pings and send them as one batch. Measured in Section 5, E4: Not met, because of 1 counted cross-city leak in the Hue part (QA-04). In part A (QA-02) the order stayed PICKED_UP during the 45 s silence, the replay was accepted in 38 ms and the trip was DELIVERED. |
| RK-04 | Risk | Medium | A malformed or overlapping entry in `config/cities.json` when Hue is switched on. | QA-04 | Open. The code checks that a point lies inside a city boundary, but it does not check for overlapping boundaries or a full schema at start-up. A start-up validator is a follow-up. See Section 5, E4 for the Hue test. |
| RK-05 | Risk | Medium | One Redis and one PostgreSQL in Docker Compose are a shared blast radius. | QA-01, QA-04 | Accepted for the pilot and documented. The production deployment view specifies Redis Sentinel or Cluster and a PostgreSQL standby. |
| RK-06 | Risk | Low | The v1 services still share one PostgreSQL schema with cross-service foreign keys (R7). | QA-04, maintainability | Partly addressed: only `chat_review` has its own schema. The rest is design only. New location data (`driver_trail`) is owned by location-service alone. |
| NR-01 to NR-04 | Non-risks | Low | Redis GEO memory (about 384 KB), the single state-machine guard, per-city key isolation, chat isolation behind the gateway. | QA-01, QA-04, QA-05, QA-07 | Sound by design and analysis. Section 5, E5 tested chat isolation and was Met. E4 tested city isolation and counted 1 cross-city leak (Not met), so that part is not confirmed by measurement. |

## 4.4 R1 to R10: status of the FoodieGo v1 risks

FoodieGo v1 listed ten risks (R1 to R10) in its own architecture document. The table copies the status recorded in `docs/v2-integration-status.md` for branch `feat/v2-update`. R1 to R6, R8 and R9 are fixed and tested. R7 is only partly done: just the `chat_review` schema is split, and the rest is design only. R10 is design only.

| ID | Severity | v1 problem | Status | What the code does |
|---|---|---|---|---|
| R1 | High | order-service moves orders to RESERVED, a state that does not exist. | Fixed and tested | One seven-state machine: CREATED, SEARCHING_DRIVER, ASSIGNED, PICKED_UP, DELIVERED, CANCELLED, FAILED. The order stays in CREATED until stock is held, payment is done and the restaurant accepts. |
| R2 | High | Out of stock moves PENDING to FAILED, which the state machine forbids. | Fixed and tested | CREATED to FAILED is allowed, for the system only, with compensation. An order left in CREATED for 30 minutes also becomes FAILED, with stock and payment released. |
| R3 | High | Nobody publishes PaymentRequested, and the payments route is missing. | Fixed and tested | order-service publishes PaymentRequested after InventoryReserved for card and wallet orders. The payment route works through the gateway and checks that the caller may read the order. |
| R4 | High | PaymentAuthorized is called but not handled. | Fixed and tested | order-service handles PaymentAuthorized. A repeated delivery has no effect. |
| R5 | Medium | The release-stock and refund commands have no consumer. | Fixed and tested | inventory-service consumes ReleaseInventoryCommand and payment-service consumes RefundPaymentCommand. |
| R6 | Medium | Inventory emits InventoryReleased while order-service waits for InventoryExpired. | Fixed and tested | One event name, InventoryReleased, on both sides. |
| R7 | Medium | One shared database with cross-service foreign keys breaks database-per-service. | Only the `chat_review` schema split is done; the rest is design only | chat-review-service keeps its tables in its own `chat_review` schema. The other services still share one schema. |
| R8 | Medium | The gateway does not check JWT, CORS is open, default secrets are in Compose. | Fixed and tested | The gateway verifies JWT and allows only listed origins. In production mode the gateway and payment-service refuse to start with a default secret. `docker-compose.yml` still has default passwords for development. |
| R9 | Medium | DeliveryService swallows errors from the status change. | Fixed and tested | Errors from the status change are passed on, and every change is recorded in `order_status_history`. dispatch-service counts worker errors in `/metrics`. |
| R10 | Low | No TLS, backups, alert rules or personal-data retention policy. | Design only | TLS at the edge, `pg_dump` with WAL archiving and Prometheus alert rules are designed but not running. Separately, location-service already deletes `driver_trail` points older than 30 days once a day (the status document still lists retention as design work). |

## 4.5 Structured peer review record

> Review mode note: before any external classroom exchange, the team ran an internal Devil's-Advocate Architecture Review that simulated an outside evaluation team (SE 403 Step 11). The questions and actions below are that internal review.

- Internal Devil's-Advocate Review Date: 2026-12-02 (Team cross-examination: Đức, Chinh, Huy)
- External peer review group: not recorded in this report; the internal review above is the record.

| # | Peer / Devil's-Advocate Review Question | Target ASR / Component | Team Finding & Architectural Action Taken |
|---|---|---|---|
| PR-1 | "What happens if dispatcher-1 experiences a 20-second GC pause after acquiring a Redis SET NX lock (ADR-005)? Doesn't dispatcher-2 steal the lock and cause a double-assignment?" | QA-03 (ADR-005 → ADR-008) | Accepted critique (RK-02). Replaced the plain SET NX lock with a fencing token: a global `INCR` counter gives each lease a higher token. order-service locks the order row (`SELECT ... FOR UPDATE`) and compares tokens, and a stale token (stored value greater than or equal to the presented one) is rejected with 409 STALE_FENCING_TOKEN. The stale dispatcher is therefore refused deterministically. Evidence: see Section 5, E3. |
| PR-2 | "At 1,000 GPS msg/s, if one slow customer browser or Redis spike backs up location-service, won't old coordinates queue up and make live map markers jump 10 seconds behind real time?" | QA-06 (ADR-002 → ADR-009) | Accepted critique (RK-01). Superseded ADR-002 with ADR-009: introduced bounded per-driver latest-wins coalescing in location-service and strict lane separation so LocationUpdated never blocks DriverMatched or OrderStatusChanged. |
| PR-3 | "If a driver enters the Hai Van / Han River tunnel for 45 seconds right after picking up food, does the server cancel the order?" | QA-02 (RK-03) | Clarified and hardened. The dead-zone grace on PICKED_UP is 120 s (much longer than 45 s), and the driver's own pings are buffered on the device and sent as one batch when the signal returns. Target: replay within 5 s, measured in Section 5, E4. End-to-end tests: `tests/e2e/api/12-offline-replay.test.mjs` and the destructive suite. |
| PR-4 | "How do you prove Hue (hue) onboarding doesn't leak into Da Nang (danang) drivers?" | QA-04 (ADR-006) | Prevented by partitioning, by design. Redis GEO keys are per city (`gf:geo:<city>`), dispatch searches only its own city, and location-service rejects pings outside the city boundary or for a disabled city. A cross-city pickup or dropoff is rejected with 400. Evidence: Section 5, E4 turned Hue on by configuration and counted 1 cross-city leak, so the isolation target was Not met (Section 5.4.6; the check that counted it was not recorded). The API tests in `tests/e2e/api` cover the rejections. |

## 4.6 Architecture evolution: v1 to v2

The v2 ideas were first built and tried in a separate stand-alone prototype, `gofood-se403-v2fix`, in November 2026. The prototype kept all state in memory and used simulated drivers. It was useful to test the fencing token, the leased queue and the dead-zone rules quickly. On 9 December 2026 the team moved those ideas into the real FoodieGo code base as new services (location-service, dispatch-service, realtime-gateway, driver-bot) on PostgreSQL, Redis and RabbitMQ. From here on, this report describes one system and the prototype is only history.

| Dimension | Architecture v1 (M2 baseline) | Architecture v2 (M3, merged into FoodieGo) | Risk reduced |
|---|---|---|---|
| Broker and GPS ingestion | ADR-002: RabbitMQ plus Redis pub/sub with no stated rule for queue growth. | ADR-009 (supersedes ADR-002): movement lane with latest-wins position per driver and batched fan-out, separate from the transactional RabbitMQ lane. | RK-01 (QA-06, QA-01) |
| Dispatcher concurrency and failover | ADR-005: Redis SET NX lock with a fixed time-to-live and passive expiry. | ADR-008 (supersedes ADR-005): leased queue (2 s lease, 500 ms sweeper), fencing token on every write, row lock plus token comparison in order-service, two dispatch instances. | RK-02 (QA-03, QA-08) |
| Offline resilience | A coarse 30-minute saga timeout with no dead-zone handling. | 120 s grace on PICKED_UP, plus a driver-side queue of pings that is sent as one batch (up to 200 points) when the signal returns. | RK-03 (QA-02) |
| FoodieGo v1 debt | R1 to R10 open in the v1 architecture document. | R1 to R6, R8 and R9 fixed with tests. R7: only the `chat_review` schema split. R10: design only. | R1 to R10 |
