# Section 0. Stage 0: Project Kickoff, Team Roles and Architectural Assumptions

## 0.1 Team organization and role mapping

The CMU-SE 403 brief assumes 4 or 5 members who cover five standard architecture roles. Our team has 3 members. We share the five roles and work together on every milestone (M0 to M5). Every member must be able to explain and defend any view, ADR, ATAM trade-off and piece of code at the oral defense.

### 0.1.1 Team role and milestone responsibility matrix

| Team Member | Primary SE 403 Roles | M0 (Kickoff) | M1 (Drivers) | M2 (Design v1 & Views) | M3 (ATAM & v2) | M4 (Prototype & QA) | M5 (Final SAD & Defense) |
|---|---|---|---|---|---|---|---|
| Nguyễn Tấn Đức | Lead Architect & Prototype Lead | Repo architecture setup, baseline FoodieGo v1 audit | Constraints, location load math, ASR prioritization (ASR-1..ASR-5) | Architectural style selection, tactics mapping, C4 L1/L2/L3 & Deployment views, ADR-001, ADR-003, ADR-006, ADR-008, ADR-009 | ATAM evaluation lead (sensitivity/trade-off points), v1 → v2 redesign (RK-01..RK-03) | Core services of the live stack (location-service, dispatch-service, realtime-gateway) | System synthesis, live architecture demo, creative "10x scale" defense |
| Nguyễn Văn Chinh | Requirements Owner & Documentation Owner | Unified 5-sentence summary, 10 clarification Qs, ASM-01..ASM-10 | Business goals (BG-01..BG-05), 7 Stakeholders + Conflict Matrix, UC-01..UC-10, Decree 13/2023 analysis | Sequence & State Machine narratives, ADR-002, ADR-004, ADR-007 | FoodieGo v1 R1–R10 reconciliation, peer review record, v2 documentation updates | Verification documentation, AI usage log curation (ai-log.md) | Supplementary .docx report, M5 .pptx deck, defense Q&A |
| Nguyễn Thế Huy | QA/Test Lead & Prototype Co-Lead | Test strategy & quality gate rules (FoodieGo.docx Sec. 11.4 baseline) | 6-part QA Scenarios (QA-01..QA-08), metric origins, Utility Tree (H,H) ranking | Tactics negative-impact audit, ADR-005, diagram legend & protocol verification | ATAM risk discovery (RK-01..RK-06) & failure-mode walkthrough | driver-bot, load and failover experiments in tests/perf, unit, API and Playwright tests, real telemetry capture & chart generation | QA evidence defense, failure-injection explanation, cross-member code walkthrough |

### 0.1.2 Role accountability check

Self-check question: which deliverables is my role accountable for at each milestone?

- Nguyễn Tấn Đức (Lead Architect & Prototype Lead) owns the architectural consistency of one FoodieGo system. He owns the tactic and style rationales and the core mobility and matching ADRs (ADR-001, ADR-003, ADR-006, ADR-008, ADR-009). He leads the ATAM v2 refactoring (RK-01, RK-02) and the implementation of the location, dispatch and realtime services.
- Nguyễn Văn Chinh (Requirements Owner & Documentation Owner) owns traceability from business goals and stakeholders through use cases and constraints into the ADRs (ADR-002, ADR-004, ADR-007). He maintains the FoodieGo R1–R10 reconciliation matrix, checks that diagrams and text agree, and compiles the final .docx report and the M5 .pptx deck.
- Nguyễn Thế Huy (QA/Test Lead & Prototype Co-Lead) owns the measurable 6-part QA scenarios (QA-01..QA-08), the utility tree ranking, ADR-005 and the ATAM risk checks. He owns the load experiments that simulate 500 to 3,000 drivers, the fault-injection runs (killing one dispatch instance, a 45 s driver dead zone) and the measured results in the evidence JSON files.

## 0.2 Unified problem understanding

### 0.2.1 Five-sentence problem summary

1. FoodieGo is our online food ordering platform. We extend it into one system that also does live food delivery dispatch and motorbike ride-hailing, serving Da Nang at launch with 3,000 concurrent active drivers and 1,500 partner restaurants, and adding Hue later by configuration only.
2. The original FoodieGo already had REST and RabbitMQ microservices (gateway, identity, restaurant, order, inventory, payment) over PostgreSQL 15, Redis 7 and RabbitMQ 3, but it left real-time push and live driver GPS out of scope (FoodieGo.docx Section 1.2) and carried 10 open architectural risks (R1–R10, Appendix A).
3. The merged system fixes the order-flow and security risks (R7 and R10 stay partly open, see Section 4) and adds a mobility and real-time plane: location-service, two dispatch-service instances, realtime-gateway and a driver-bot fleet, all on Redis 7 GEO and pub/sub, next to a fault-isolated chat-review-service.
4. The central challenge is to ingest ephemeral GPS at high rate with low latency (3,000 drivers × 1 ping per 3 s = 1,000 msg/s, map update within 2 s) while keeping order and ride matching strictly consistent (no double assignment with two dispatchers, no lost trip when a driver loses signal for 45 s).
5. We check the resulting Architecture v2 with a shortened ATAM and with measured experiments on the real Docker Compose stack, so every result in Section 5 comes from a run of the compose stack. Planning figures in Sections 0 and 1 are calculated from stated assumptions.

### 0.2.2 Why this system is harder than a standard CRUD application

A standard CRUD application serves low-concurrency request/response writes against one relational database. Our system has five structural difficulties that break a naive CRUD design.

1. High-frequency geospatial ingestion versus relational storage. 3,000 drivers × 1 GPS update per 3 s is 1,000 msg/s, or about 17.28 GB/day of raw data if we kept 24 hours. Writing that into PostgreSQL and scanning it with distance queries would saturate disk I/O and connections (max_connections=1000 is shared by all FoodieGo services, FoodieGo.docx Section 10). Hot position state must live in Redis GEO. Transactional state stays in PostgreSQL.
2. Different consistency needs on different planes. A driver position needs latest-wins, eventually consistent handling, and dropping a stale ping is fine. An order or ride transition (SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED) needs a single winner and idempotent delivery. One broker setup for both planes would either corrupt orders or block them behind GPS traffic.
3. Races between horizontally scaled dispatchers. We run two dispatch-service instances (`dispatch-1`, `dispatch-2`) so that one crash does not stop matching and so that an 800-order lunch peak can be absorbed. Two instances can try to assign the same order to different drivers. We stop this with job leases, an offer per order, and a fencing token that the order-service checks on every write.
4. Unreliable mobile connectivity. Drivers ride through tunnels, elevators and weak cells in Da Nang and Hue. If the server cancels or reassigns an order after 30 to 45 s of silence, it creates ghost trips and disputes. We use state-dependent windows: a silent driver is shown as lost after 10 s, the trip is kept for a 120 s grace period, and the driver app queues pings and replays them in order.
5. Failure isolation and multi-city growth without code forks. Chat and reviews (chat-review-service, port 3006) must fail without taking down ordering (99.9% availability at peak). Going from `danang` to `hue` must work through `config/cities.json` only, with no change to business logic.

## 0.3 Architectural clarification questions and team assumptions (ASM-01..ASM-10)

Before we derived drivers and ADRs, we wrote 10 architect-level questions. The answers below are binding assumptions for the whole report.

| ID | Clarification Question | Team Decision / Architectural Assumption | Impacted Drivers & ADRs |
|---|---|---|---|
| ASM-01 | Does the new work replace FoodieGo v1 or extend it? | Extend it, inside the same monorepo. All v1 containers stay: web, API gateway (3000), identity (3001), restaurant (3002), order (3003), inventory (3004), payment (3005), PostgreSQL 15, RabbitMQ 3, Redis 7. We repair risks R1–R10 and add chat-review-service (3006), location-service (3007), dispatch-service (3008, two instances), realtime-gateway (3009) and the driver-bot. | BG-05, ADR-001 |
| ASM-02 | How many active drivers, restaurants and peak bursts must Da Nang support at pilot launch? | 3,000 concurrent active drivers, 1,500 partner restaurants, peak windows 11:00–13:00 and 17:00–20:00, burst ceiling 800 orders in 5 minutes (about 2.67 orders/s on average, 8–10 orders/s in a sub-minute spike). FoodieGo v1 assumed 5,000 orders/day (FoodieGo.docx Table 16). We raise this because food and ride demand are now combined. | QA-01, QA-06 |
| ASM-03 | What is the GPS reporting cadence and payload budget? | Each active driver sends 1 GPS ping every 3 s (1,000 msg/s at 3,000 drivers). A ping is compact JSON of about 200 bytes (lat, lng, heading, speed, recordedAtMs). The driver's browser sends it with the driver's own JWT to `POST /api/v1/location/ping`. The server accepts at most 2 pings per second per driver and up to 200 points in one replay batch. | QA-06, ADR-007, ADR-009 |
| ASM-04 | Do we store every raw 3-second GPS ping? | No. Live queries read only the latest position in Redis GEO (well under 1 MB for 3,000 drivers). Cold history keeps one breadcrumb every 15 s per driver, only while the driver has an active order (ASSIGNED or PICKED_UP). Rows live in the `driver_trail` table and a daily job deletes rows older than 30 days, following Vietnam Decree 13/2023/ND-CP. | Legal, ADR-007 |
| ASM-05 | How long can a driver be offline before an active order is at risk? | We tolerate cellular dropouts of 45 s without any action. A driver silent for more than 10 s is drawn as lost on the admin map. The grace period is 120 s (more than 2.6× the 45 s drop). After 120 s, a PICKED_UP trip is kept and the admin and customer are warned. An ASSIGNED order goes back to SEARCHING_DRIVER. A new search widens its radius 2 km → 5 km → 8 km at 0, 40 and 80 s and ends at 120 s. | QA-02, State Machine |
| ASM-06 | When does dynamic surge pricing apply? | Every 3 s each city computes searching orders divided by available drivers. If the ratio is above 1.5, the multiplier is 1 + (ratio − 1.5) × 0.5, never below 1.25 once active and never above 2.5. Otherwise it is 1.0. The result is stored per city and published as `SurgeUpdated`. | QA-01, UC-08, ADR-003 |
| ASM-07 | Which payment and map providers do we use in this course project? | Cash on delivery (COD) is the main payment path for both food and rides. The order stays `COD_PENDING` until the driver delivers, then order-service emits `CashCollected` and payment-service records the payment. Card and wallet keep the simulated gateway (mock PSP with HMAC-SHA256 signed webhooks). VNPay is not integrated. Maps use Leaflet with OpenStreetMap tiles. There is no SMS or push integration. | BC-05, QA-07 |
| ASM-08 | How is Hue different from Da Nang when we expand? | Hue is one more entry in `config/cities.json`: its own bounding box, base fare, surge limits and Redis GEO key (`gf:geo:hue`). It ships disabled. Enabling it needs no code change and no cross-city matching is possible. | QA-04, ADR-006 |
| ASM-09 | What are the consistency semantics if the broker or the WebSocket backplane lags? | The GPS stream accepts dropping stale positions (latest wins) to protect the p95 display latency of 2,000 ms. Order and ride state events (`OrderStatusChanged`, payment and inventory events) use at-least-once delivery, a transactional outbox and idempotent consumers, and are never dropped. | QA-02, QA-03, QA-06, ADR-008, ADR-009 |
| ASM-10 | How do we take genuine measurements on the course host? | There is one runtime: the full Docker Compose stack (`docker-compose.yml`) on the documented Windows 10 host with Docker Desktop. All measured results in Section 5 are real runs of that stack with the compose settings recorded next to each result. Planning figures in Sections 0 and 1 are calculated from stated assumptions, not measured. | TC-02, M4 verification |

## 0.4 Repository structure

The repository is the FoodieGo pnpm monorepo. The SE 403 material sits in `docs/se403`. The tree below is the real one on branch `feat/v2-update`.

```
FoodieGo/
├── apps/                          13 apps, one folder each
│   ├── web/                       React 19 SPA (customer, driver, restaurant, admin), :8080 locally
│   ├── gateway/                   API gateway, JWT check, chat circuit breaker (3000)
│   ├── identity-service/          users, login, approvals (3001)
│   ├── restaurant-service/        restaurants, menus (3002)
│   ├── order-service/             orders, state machine, outbox, internal dispatch API (3003)
│   ├── inventory-service/         stock reservation (3004)
│   ├── payment-service/           payments, COD records, mock PSP webhooks (3005)
│   ├── chat-review-service/       chat and reviews, own schema (3006)
│   ├── location-service/          GPS ingest, Redis GEO, driver_trail (3007)
│   ├── dispatch-service/          matching, offers, leases, surge, sweepers (3008, two instances)
│   ├── realtime-gateway/          WebSocket fan-out from Redis pub/sub (3009)
│   ├── driver-bot/                simulated drivers and customers (no port)
│   └── food-service/              catalog service, not started by docker-compose.yml
├── packages/                      shared libraries
│   ├── geo/                       cities, OSM road graph, pricing, surge formula
│   ├── realtime/                  Redis keys, channels, JWT and internal-token helpers
│   ├── contracts/, rabbit/        event schemas and RabbitMQ adapter (outbox, inbox, DLQ)
│   ├── platform-sdk/, shared-auth/, problem/, persistence/, database/, logger/, metrics/, otel/
│   └── api-sdk/, ui/, types/, utils/, config/, core/, retry/, testing/, ai/ and others
├── infrastructure/
│   ├── postgres/migrations/       001 ... 020_v2_live_dispatch.sql
│   └── grafana/, prometheus/, promtail/, tempo/
├── config/cities.json             danang (enabled), hue (disabled)
├── scripts/                       demo/ (seed and reset), osm/ (road graph fetch), e2e and load helpers
├── tests/
│   ├── e2e/api/                   API tests 01 ... 14 on the live stack
│   ├── e2e/destructive/           failure drills (chat isolation, queue outage, dispatcher failover)
│   ├── e2e/browser/               Playwright browser tests
│   ├── e2e/evidence/              Playwright flows with video, screenshots and trace
│   └── perf/                      load harness for experiments E1 to E5, results in out/
├── docs/
│   ├── ADR/                       repository ADRs (numbering explained in Section 3.10)
│   ├── se403/                     this report: report/, figures/, build/, baseline/
│   └── superpowers/specs/         design specs, including the live-merge spec
├── docker-compose.yml             full stack: 24 compose services, 21 long-running in the demo stack
│                                  (minus the one-shot migration runner and the optional SonarQube pair); web is on
│                                  port 80 here and on 8080 through docker-compose.override.yml
└── pnpm-workspace.yaml            apps/* and packages/*
```
