# Section 1. Milestone 1: Architectural Drivers, Load Math and Utility Tree

## 1.1 Measurable business goals (BG-01..BG-05)

| ID | Business Goal | Measurable Success Target | Linked QA Scenarios |
|---|---|---|---|
| BG-01 | Run one Da Nang platform for food delivery and motorbike rides on top of FoodieGo v1.0. | Support 3,000 concurrent active drivers and 1,500 partner restaurants in Da Nang (`danang`) with a live map (p95 ≤ 2,000 ms). | QA-06 |
| BG-02 | Capture lunch (11:00–13:00) and dinner (17:00–20:00) demand without outages. | Process 800 orders in 5 minutes at peak with p95 driver matching ≤ 10 s, error rate < 1% and ≥ 99.9% ordering availability even if chat and reviews fail. | QA-01, QA-05 |
| BG-03 | Keep order fulfillment trustworthy and never dispatch one order twice. | 0 double-assigned orders, 0 lost orders during a transient 45 s driver signal drop, and ≤ 10 s recovery if one dispatch instance crashes. | QA-02, QA-03, QA-08 |
| BG-04 | Expand across Central Vietnam, starting with Hue (`hue`), without an engineering rewrite. | Onboard a new city by editing `config/cities.json` in ≤ 1 engineering day with 0 core code changes and 0 cross-city leaks. | QA-04 |
| BG-05 | Protect customer and driver data, prevent financial and role abuse, and resolve FoodieGo v1 R1–R10. | 100% rejection (401/403) of forged webhooks and unauthorized state transitions. Comply with Vietnam Decree 13/2023/ND-CP through bounded GPS retention (30 days) and PII controls. | QA-07, ADR-007 |

## 1.2 Stakeholders and the stakeholder conflict matrix

### 1.2.1 The seven stakeholders

| # | Stakeholder | Role and interaction | Primary concerns | Top quality attributes |
|---|---|---|---|---|
| 1 | Customer | Orders food or a motorbike ride, watches the driver on a live map, pays cash on delivery (card and wallet use the simulated gateway), chats and rates. | Fast driver matching, accurate live map, fair price during rain and peak, location privacy, ordering that still works when chat is broken. | Performance (QA-01, QA-06), Availability (QA-05), Privacy |
| 2 | Driver | Accepts offers within 15 s, picks up and delivers, sends GPS every 3 s from the browser, works through unstable 4G zones. | No cancelled trip during a short tunnel or signal drop. Never arriving at a restaurant to find another driver took the order. Correct cash to collect. | Reliability (QA-02, QA-03), Availability |
| 3 | Merchant / Restaurant | Manages menus (1,500 restaurants in Da Nang), accepts orders, marks them ready. | Order state in step with food preparation. No stale orders piling up at the counter during the rush. | Consistency (QA-03), Performance (QA-01) |
| 4 | Dispatch Team | Watches supply and demand, surge multipliers and stuck or unmatched orders across cities. | Fast matching (≤ 10 s), surge that switches on when demand/supply is above 1.5, a clear view of each city (`danang`, `hue`). | Performance (QA-01), Scalability (QA-04), Fault Tolerance (QA-08) |
| 5 | Customer Support | Resolves complaints, lost deliveries, refunds and driver–customer disputes. | A complete `order_status_history` timeline and sampled trip breadcrumbs to settle disputes. | Auditability, Reliability (QA-02), Traceability |
| 6 | Accounting / Finance | Reconciles cash collected by drivers, payments, refunds and merchant payouts at end of day. | No forged payment webhooks. Exact, idempotent payment records. No double payout for a trip assigned twice. | Security (QA-07), Consistency (QA-03) |
| 7 | Operations / DevOps | Runs containers, watches Prometheus, Loki and Tempo (FoodieGo.docx Sec. 11.3), controls storage cost, deploys new cities. | Bounded Redis and PostgreSQL growth, dispatcher recovery within 10 s, city onboarding by configuration (≤ 1 day), fault isolation. | Modifiability (QA-04), Fault Tolerance (QA-08), Cost-Efficiency |

### 1.2.2 Stakeholder conflict matrix

| Conflicting Pair | Nature of the conflict | Architectural resolution |
|---|---|---|
| Customer and Dispatch vs. Operations and Finance (storage cost) | Customers and Dispatch want live map updates within 2 s from 3 s pings. Operations and Finance refuse to store 17.28 GB/day of raw GPS in PostgreSQL. | Keep the latest position per driver in Redis GEO and write only sampled breadcrumbs (one point per 15 s, only on an active trip) to cold storage (ADR-007). |
| Driver vs. Customer and Dispatch (offline timeout) | Drivers need a long grace period so a 45 s dead zone does not cancel the trip. Customers and Dispatch want quick reassignment if a driver abandons a trip. | Timeouts depend on state. The search for a driver ends at 120 s. A silent driver is shown as lost after 10 s. After a 120 s grace period a PICKED_UP trip is kept and flagged, and an ASSIGNED order goes back to search. The driver app queues pings and replays them on reconnect (QA-02). |
| Customer privacy (Decree 13) vs. Support and Accounting (audit) | Decree 13/2023/ND-CP requires data minimization and deletion for location and personal data. Support and Accounting need trip and payment evidence. | Separate GPS breadcrumbs (30-day purge) from the immutable ledgers (`order_status_history`, `payments`), which reference only opaque UUIDs. |
| Driver (earnings) vs. Customer (fair price) | Drivers want higher surge in lunch and rain peaks. Customers leave if surge jumps or looks opaque. | A deterministic surge formula that starts only when demand/supply is above 1.5, is capped at 2.5, and is locked into the price shown at quote or checkout (QA-01). |

## 1.3 Use-case view (UC-01..UC-10) and critical exceptions

FoodieGo v1 already had UC-01 to UC-05 (FoodieGo.docx Section 4, Table 9). We extend them and add UC-06 to UC-10 for rides, live tracking, surge, chat and failure recovery.

| ID | Use Case | Primary Actors | Brief Flow Summary | Critical Exception Flows |
|---|---|---|---|---|
| UC-01 | Place Food Order (Checkout) | Customer, Merchant, System | The customer submits the cart with an Idempotency-Key. Order Service snapshots menu prices, computes the delivery fee from OSM road distance times the city tariff times the surge multiplier, and commits the order plus `OrderPendingReservation` through the outbox. | E1.1: A duplicate Idempotency-Key returns the cached 201 result (0 duplicate orders). E1.2: Stock reservation fails (`ReservationFailed`) and the order moves to FAILED cleanly (fixes R2). An address without coordinates is rejected with 400 `ADDRESS_NEEDS_LOCATION`. |
| UC-02 | Pay and End-of-Day Cash Reconciliation | Customer, Driver, Payment, Accounting | Cash is the main path. The order waits as `COD_PENDING` and no `PaymentRequested` is sent. On DELIVERED, Order Service emits `CashCollected` and Payment Service records the cash payment. Card and wallet orders still go through the simulated gateway with an HMAC-SHA256 signed webhook. | E2.1: A forged signature or a timestamp older than 300 s is rejected with 403 and counted in security metrics (QA-07). E2.2: A card payment fails after reservation and `ReleaseInventoryCommand` returns the stock (fixes R5). Cancelling a cash order sends no refund command. |
| UC-03 | Merchant Accepts and Prepares Order | Merchant | The merchant accepts the order. Once stock and payment are also confirmed, the order moves CREATED → SEARCHING_DRIVER and the driver search starts. The customer can cancel only before this acceptance. | E3.1: The merchant rejects, or the order is still CREATED after 30 minutes. Compensation sends `ReleaseInventoryCommand` and, for non-cash orders, `RefundPaymentCommand`. |
| UC-04 | Driver Accepts an Offer, Picks Up and Delivers | Driver, Customer | Dispatch sends a driver a 15 s offer. The driver accepts (ASSIGNED), collects the food or the passenger (PICKED_UP) and completes the trip (DELIVERED). Every step goes into `order_status_history`. | E4.1: A wrong role, or a driver who is not the assigned driver, calls PICKED_UP and gets 403 (QA-07). E4.2: A failed status update is returned to the caller and retried, not swallowed (fixes R9). E4.3: An offer that expires after 15 s goes to the next driver. |
| UC-05 | Admin Approves Driver or Merchant and Configures City | Operations, Admin | The admin approves PENDING merchant and driver accounts in Identity Service and enables or disables a city in `config/cities.json` (`danang`, `hue`). | E5.1: An unapproved driver cannot stream GPS or accept an offer (401/403). E5.2: A ping outside every enabled city's bounding box is dropped, so a disabled city never receives driver positions (QA-04). |
| UC-06 | Request Motorbike Ride | Customer, Driver | The customer picks pickup and drop-off. The system returns a quote (OSM road distance, fare, surge, city), creates the RIDE order and moves it CREATED → SEARCHING_DRIVER. A quote is valid for 120 s. | E6.1: Pickup and drop-off in different cities, or in a disabled city, are rejected with 400 (QA-04). E6.2: No driver accepts within 120 s (radius 2 → 5 → 8 km) and the order moves to FAILED. |
| UC-07 | Stream Driver GPS and Track on a Live Map | Driver, Customer, Dispatch | The driver's browser sends a ping every 3 s to location-service. It validates the ping, updates Redis GEO and publishes `LocationUpdated`. realtime-gateway pushes it over WebSocket to the admin map (batched 10 times a second) and to the customer who owns the order. | E7.1: A stale or duplicate ping never overwrites the newer position (latest wins). E7.2: A ping implying more than 120 km/h is dropped. E7.3: More than 2 pings per second from one driver get 429. |
| UC-08 | Dynamic Surge Pricing | Dispatch, System | Every 3 s dispatch-service compares searching orders with available drivers in each enabled city and stores the multiplier. When the ratio is above 1.5, it publishes `SurgeUpdated`. | E8.1: If the surge value is missing, order-service uses 1.0 and orders continue. A quote locks its surge for 120 s. |
| UC-09 | In-Trip Chat and Post-Trip Review | Customer, Driver, Merchant | Customer and driver chat through chat-review-service (3006) while the order is ASSIGNED or PICKED_UP. After DELIVERED the customer rates the restaurant (food) or the driver (ride). | E9.1: chat-review-service crashes or times out. The gateway breaker answers 503 `CHAT_DEGRADED`. Ordering and dispatch stay available (QA-05). |
| UC-10 | Driver Disconnect, Re-Dispatch and Failover | Driver, System, Dispatch | Covers a 45 s signal drop (the driver app queues pings and replays them) and a dispatch instance crash mid-burst (job lease expires and the other instance reclaims it). | E10.1: A driver offline for ≤ 120 s keeps the trip and the replay syncs within ≤ 5 s (QA-02). E10.2: `dispatch-1` is killed, `dispatch-2` reclaims its jobs in ≤ 10 s, 0 double assignments (QA-03, QA-08). |

## 1.4 Technical, business and legal constraints

### 1.4.1 Constraint versus requirement

Self-check question: how does a constraint differ from a requirement? Give a concrete example.

A requirement says what the system must do or how well. It is open to design trade-offs. Example: QA-01 asks for driver matching at p95 ≤ 10 s during an 800-order, 5-minute lunch peak. We choose Redis GEO and competing dispatchers to reach it.

A constraint is a fixed boundary from technology, budget, schedule or law, and it exists before the architecture starts. Examples: Vietnam Decree 13/2023/ND-CP limits personal data and retention. BC-01 sets zero licensing budget and a fully open-source stack.

### 1.4.2 Constraint inventory

| Category | ID | Constraint | Architectural impact |
|---|---|---|---|
| Technical | TC-01 | Extend the FoodieGo v1 stack (FoodieGo.docx Table 7 TC-01–TC-04): Node.js 20 with ES modules (`node:20-alpine` images), Express, React 19 SPA, PostgreSQL 15, Redis 7, RabbitMQ 3, pnpm monorepo. | Reuse the core services (ports 3000–3005), the transactional outbox and inbox, and the `@foodiego/*` contracts. Add chat-review-service (3006), location-service (3007), dispatch-service (3008) and realtime-gateway (3009) in the same monorepo. |
| Technical | TC-02 | One containerized reference runtime. The whole stack starts with `docker compose up`. Measurements are taken on a Windows 10 host with Docker Desktop. | One compose file for all services and for the experiments. Compose settings that change for a run are recorded with its result. |
| Technical | TC-03 | The database and the brokers are separate systems. PostgreSQL 15 and RabbitMQ 3 or Redis 7 share no distributed transaction. | State changes use the outbox, the idempotent inbox and fenced writes (ADR-008). Order-service is the only writer of order state. Other services call its internal API with `x-internal-token`. We never rely on a dual write. |
| Technical | TC-04 | PostgreSQL runs as `postgres:15-alpine` without PostGIS. | Radius search uses Redis GEO. Road distance for pricing uses an offline OSM road graph in `packages/geo`. No SQL geo index. |
| Business | BC-01 | Zero licensing budget and a 15-week course schedule for a 3-person team (FoodieGo.docx Table 8 BC-04, BC-05). | Open-source tools only: Redis, RabbitMQ, PostgreSQL, Leaflet with OpenStreetMap, Node.js. Card and wallet use a simulated gateway. No live VNPay or Stripe contract. |
| Business | BC-02 | The server is the single source of truth and every call is authenticated (FoodieGo.docx BC-02, BC-03). No guest checkout. Prices, surge and state transitions are checked server-side. | Every HTTP and WebSocket call needs a verified JWT and a role check. Client-supplied prices, statuses and driver ids are ignored. The driver id always comes from the token. |
| Business | BC-03 | Cash on delivery is the main payment method. | Cash orders skip `PaymentRequested`, wait as `COD_PENDING` and are recorded at delivery by `CashCollected`. Cancelling a cash order issues no refund. |
| Legal | LC-01 | Vietnam Decree 13/2023/ND-CP (FoodieGo.docx Table 8 Legal) protects names, phones, addresses, licence data and continuous GPS history. | Data minimization: no raw 3 s history, a 30-day purge of `driver_trail`, and personal data kept apart from the audit ledgers (ADR-007). |

## 1.5 Location load and storage engineering math

Every number in QA-06 and ADR-007 comes from the fleet parameters below.

### 1.5.1 Ingestion throughput and bandwidth

- Fleet and cadence: 3,000 active drivers × (1 GPS update / 3 s) = 1,000 msg/s at sustained peak.
- Payload: a compact JSON ping (lat, lng, heading, speed, recordedAtMs) is about 200 bytes.
- Bandwidth: 1,000 msg/s × 200 B = 200 KB/s (about 1.6 Mbps of payload). With HTTP headers, expect roughly 250–300 KB/s plus request overhead.

### 1.5.2 Daily storage growth if we kept everything

1. 24-hour theoretical ceiling for the full fleet:

> 1,000 msg/s × 86,400 s/day = 86,400,000 messages/day. 86,400,000 × 200 bytes = 17,280,000,000 bytes, about 17.28 GB/day (about 518.4 GB/month raw).

With PostgreSQL row headers (about 24 B per row) and B-tree indexes, storing all raw pings would pass 25–30 GB/day and cause heavy vacuum and WAL write amplification.

2. A realistic 14-hour operating window (07:00–21:00) at about 60% average duty, so 1,800 active drivers:

> (1,800 / 3) msg/s × (14 × 3,600 s) = 600 × 50,400 = 30,240,000 messages/day. 30,240,000 × 200 bytes, about 6.05 GB/day.

### 1.5.3 Storage retention decision (ADR-007)

- Decision: do not store raw 3 s GPS history in PostgreSQL.
- Hot state (Redis GEO plus a driver hash): only the latest coordinate and status per driver (`GEOADD gf:geo:{cityId}` and a `gf:drv:{driverId}` hash). For 3,000 drivers this is about 3,000 × 128 B (assumed size per driver), or 384 KB, far below 1 MB.
- Cold audit trail (`driver_trail`): one breadcrumb every 15 s per driver, only while the driver has an active order. Assume 5,000 to 10,000 trips a day, 25 minutes on average, so 100 points per trip. That is 0.5 to 1 million rows a day. At an assumed 150 B per row with indexes, this is roughly 75 to 150 MB/day, around 99% less than the 17.28 GB/day ceiling. A daily job deletes rows older than 30 days, so the table holds a steady 2 to 5 GB.

## 1.6 Quality attribute scenarios (QA-01..QA-08)

All 8 scenarios use Bass et al.'s six-part form. They cover performance, reliability, scalability and modifiability, availability, security and fault tolerance.

| ID | Attribute & Rank | Source | Stimulus | Artifact | Environment | Response | Response Measure | Metric Origin & Evidence |
|---|---|---|---|---|---|---|---|---|
| QA-01 | Performance (H,H) ASR-1 | Customers (food and ride) | A lunch burst of 800 orders in 5 minutes across Da Nang | Order Service, dispatch-service (two instances), Redis GEO | 12:00 peak with 3,000 active drivers and a demand/supply ratio above 1.5 | Dispatch searches Redis GEO by radius (2 → 5 → 8 km), computes surge, locks the nearest free driver, sends a 15 s offer and, on accept, writes ASSIGNED with a fencing token | Matching p95 ≤ 10 s to ASSIGNED, error rate < 1%, surge above 1.0 when demand/supply > 1.5 | Topic 3 rubric (≤ 10 s). Measured in experiment E2 (Section 5.4.4), the 800-order burst: p95 to ASSIGNED was 21,202 ms and errors were 0%. Verdict Not met. |
| QA-02 | Reliability (H,H) ASR-2 | Driver browser client | The driver loses cellular signal for 45 s while PICKED_UP | location-service, dispatch-service, realtime-gateway | Active trip in an urban dead zone, 120 s grace period | The server keeps the trip. The driver app queues pings and replays them in time order on reconnect. | 0 lost orders, 0 premature cancellations, replay finished ≤ 5 s after reconnect | Topic 3 mandatory scenario (b), and 120 s ≫ 45 s. Measured in experiment E4 (Section 5.4.6): the trip stayed PICKED_UP and the replay was accepted in 38 ms. The E4 verdict was Not met, because of the cross-city leak counted in the Hue part (QA-04). |
| QA-03 | Reliability (H,H) ASR-3 | Two dispatch instances | `dispatch-1` and `dispatch-2` both try to match the same SEARCHING_DRIVER order | dispatch-service, Redis (queue, offers, `gf:fencing`), order-service | Concurrent peak matching with two replicas | One offer per order (atomic Lua script), a driver lock, and a monotonic fencing token. Order-service rejects a write whose token is not newer. | double_assigned = 0. The loser skips, or gets 409 `STALE_FENCING_TOKEN`. | Topic 3 mandatory scenario (c). Measured in experiment E3 (Section 5.4.5): 0 orders were double-assigned. The E3 verdict was Not met, because the orders settled in 63.9 s against a target of at most 60 s. |
| QA-04 | Scalability / Modifiability (H,H) ASR-4 | Operations / DevOps engineer | Onboard Hue (`hue`) next to Da Nang (`danang`) | `config/cities.json`, location-service, dispatch-service, realtime-gateway | Multi-city deployment | Services reload the city list when the file changes. Hue gets its own GEO key `gf:geo:hue`, fares and surge limits. | Onboarded in ≤ 1 engineering day, 0 core code edits, 0 cross-city matching leaks | Topic 3 mandatory scenario (d) and ADR-006. Measured in experiment E4 (Hue run, Section 5.4.6): 0 code changes, 50 of 50 Hue orders matched and 1 cross-city leak counted. The check that counted it was not recorded, and the verdict was Not met. API test 11 also covers Hue. |
| QA-05 | Availability (H,M) | Infrastructure fault | chat-review-service (3006) crashes or hangs during the lunch peak | API Gateway (3000), Order Service (3003), chat-review-service | 12:00 peak (800 orders in 5 min) | The gateway calls chat with an 800 ms deadline and a circuit breaker. Ordering and dispatch never call chat. | Core ordering and dispatch stay ≥ 99.9% available. Chat shows a degraded message (503 `CHAT_DEGRADED`). | Topic 3 rubric (99.9%). Measured by the chat isolation drill and experiment E5 (Section 5.4.7): 1,000 of 1,000 orders succeeded while chat was stopped. Verdict Met. |
| QA-06 | Performance (H,H) ASR-5 | 3,000 active drivers | Each driver sends 1 GPS update every 3 s (1,000 msg/s sustained) | location-service (3007), Redis GEO and pub/sub, realtime-gateway (3009) | Normal-to-peak traffic with admin map subscribers | location-service validates each ping, keeps the latest position, updates Redis GEO and publishes `LocationUpdated`. The gateway sends batches to admin sockets. | Ingestion ≥ 1,000 accepted pings/s. End-to-end map latency p95 ≤ 2,000 ms. | Topic 3 rubric (3,000 / 3 s = 1,000 msg/s, ≤ 2 s). Measured in experiment E1 (Section 5.4.3): the accepted rate was 183 to 270 pings/s, and map latency at p95 was 4,372 to 5,213 ms from the 985-driver step up. Verdict Not met. |
| QA-07 | Security (H,M) | External attacker or malicious client | A forged or replayed payment webhook, or a customer tries a driver-only transition (PICKED_UP) | Payment Service (3005), API Gateway (3000), order state machine | Internet-facing endpoints under untrusted traffic | HMAC-SHA256 with `timingSafeEqual` and a 300 s replay window reject forged webhooks. JWT and role guards reject wrong-role transitions. Dispatch accepts only internal calls with `x-internal-token`. | 100% rejected (401/403), 0 unauthorized state or payment changes | FoodieGo.docx Sec. 3.1 QA-02 and Sec. 11.1–11.2. Checked by API tests 03, 04, 07 and 14, and under load in experiment E2, where 300 of 300 wrong-role and forged requests were refused (the E2 verdict was Not met on matching time, not on this part). |
| QA-08 | Fault Tolerance (M,H), verified with ASR-3 | Runtime process failure | `dispatch-1` is hard-killed in the middle of a burst while it holds job leases | dispatch-service (`dispatch-1`, `dispatch-2`), job lease and reclaim sweep | Peak burst with 2 replicas | A lease lasts 2 s. Every 500 ms each instance moves jobs with an expired lease back to the pending queue. The survivor picks them up. | The survivor reclaims in ≤ 10 s, 0 lost orders, 0 double assignments | Topic 3 prototype requirement (stop a dispatcher). Measured in experiment E3 (Section 5.4.5): reclaim was 251 ms and 0 orders were double-assigned. The E3 verdict was Not met, because the orders settled in 63.9 s against a target of at most 60 s. Destructive test 03 covers the same kill. |

## 1.7 Utility tree and ASR prioritization

### 1.7.1 Quality attribute utility tree

The tree groups the eight scenarios under six quality attributes. Each leaf is ranked by business importance and technical risk, written as (importance, risk).

![Utility tree of FoodieGo mapping Performance, Reliability, Scalability and Modifiability, Fault Tolerance, Availability and Security to QA-01..QA-08.](../figures/utility-tree.png)

| Attribute | Leaf scenario | Scenario | Rank |
|---|---|---|---|
| Performance | Match at p95 ≤ 10 s at 800 orders per 5 minutes. Surge above 1.0 when demand/supply > 1.5. | QA-01 | (H,H) ASR-1 |
| Performance | 1,000 GPS msg/s ingested. End-to-end map latency p95 ≤ 2,000 ms. | QA-06 | (H,H) ASR-5 |
| Reliability | Survive a 45 s signal drop in PICKED_UP (0 lost, replay ≤ 5 s). | QA-02 | (H,H) ASR-2 |
| Reliability | Zero double assignments under concurrent dispatchers. | QA-03 | (H,H) ASR-3 |
| Scalability / Modifiability | Onboard Hue by `config/cities.json` in ≤ 1 day, 0 core edits, 0 cross-city leaks. | QA-04 | (H,H) ASR-4 |
| Fault Tolerance | Hard-kill one of two dispatchers mid-burst, reclaim ≤ 10 s, 0 lost or duplicate. | QA-08 | (M,H), verified with ASR-3 |
| Availability | A chat-review-service failure does not degrade ordering (< 0.1% impact). | QA-05 | (H,M) |
| Security | A forged webhook or an invalid actor transition is 100% rejected (401/403). | QA-07 | (H,M) |

### 1.7.2 Why (H,H), (H,M) and (M,H)

Self-check question: why are QA-01, QA-02, QA-03, QA-04 and QA-06 ranked (H,H) while QA-05 and QA-07 are ranked (H,M)?

- The five (H,H) scenarios (ASR-1 to ASR-5) have high business importance, because each governs revenue, driver and customer trust, or our expansion plan. They also carry high technical risk. FoodieGo v1's REST, RabbitMQ and polling design could not solve them. They need geospatial indexing, real-time push, fenced distributed matching, offline reconciliation and city isolation.
- QA-05 (availability) and QA-07 (security) have high business importance, since an ordering outage or a forged payment costs money and trust right away. Their technical risk is medium because FoodieGo v1 already proved the patterns: asynchronous saga isolation, HMAC-SHA256 webhook checks with a 300 s replay window, and JWT with role checks (FoodieGo.docx Sec. 5.1 and 11.1–11.2). Applying them to chat-review-service and to the new state machine takes discipline, not new distributed-systems work.
- QA-08 (fault tolerance) is (M,H). A process crash mid-burst is rarer than normal peak load, so business frequency is medium. The risk is high because recovery of a lease can split the brain. It tests the same lease and fencing mechanism as QA-03, so we verify it together with the five (H,H) ASRs.
