# Appendix B. Oral Defense Q&A Bank

## B.1 The three mandatory Topic 3 questions

### Mandatory Q1: Why do driver location updates and order state transitions need different consistency models?

- Driver location is short-lived state that is overwritten all the time. 3,000 drivers sending one ping every 3 seconds make about 1,000 pings per second, around 17.28 GB per day if every ping were stored. If ping #10 arrives after ping #11, ping #10 is useless. In `location-service` a newer ping replaces the live position in Redis (GEO index plus a per-driver hash). An older or duplicate ping goes only to the trail and never moves the position. The driver's busy or free status is never taken from the client. The rate limit is 2 pings per second per user, so one client cannot flood the lane. This is latest-wins, eventual consistency (ADR-009), and it protects PostgreSQL from raw GPS volume (ADR-007).
- Order state (CREATED, SEARCHING_DRIVER, ASSIGNED, PICKED_UP, DELIVERED) carries money, food preparation and a driver's time. Losing or reordering an assignment gives a driver two orders or an unpaid order. order-service is the only writer of order state. An assignment is written with a fencing token, and order-service locks the order row and rejects it with 409 if the stored `dispatch_fencing_token` is not lower (ADR-008). Events use the outbox and inbox with idempotent consumers. This is strict, single-winner consistency.

### Mandatory Q2: What happens to the customer's live map when the broker or WebSocket channel lags, and what loss is acceptable?

- What happens under lag (RK-01, ADR-009). If location frames queued up behind a slow consumer, the map would show a driver many seconds behind reality and offers to drivers would also be late.
- What FoodieGo does.
  1. Lane isolation. Orders and offers travel on RabbitMQ and on their own Redis channels. High-rate location data is a separate lane.
  2. Latest-wins. Only the newest position per driver is kept. The admin map receives frames in batches, at most 10 times per second.
  3. Reconnect. The WebSocket client reconnects with growing delays and then fetches the current state again. The server does not replay missed messages. If the socket stays down, the customer order page asks the server every 5 seconds. The server pings each socket every 15 seconds.
- Acceptable and unacceptable loss. Dropping an intermediate GPS point is acceptable, because the marker simply jumps to the newest point. Losing an order status change, an offer or a saga event is not acceptable.
- Evidence. The target is a map latency of at most 2,000 ms at the 95th percentile. See Section 5, E1 for the measurement. E1 measured 4,372 to 5,213 ms at p95 from 985 online drivers up (Not met).

### Mandatory Q3: How does FoodieGo expand to a new city such as Hue purely through configuration?

1. Declarative registry. `config/cities.json` lists, for each city, `id`, `enabled`, bounding box, centre, base fare, `baseKm`, `perKmVnd`, surge threshold and cap, `searchRadiiKm` (2, 5, 8), `offerTimeoutSec` (15) and `searchTimeoutSec` (120). The file is bind-mounted into every live service.
2. Reload without redeploy. `packages/geo` checks the file's modification time (`reloadIfChanged()`), so a change is picked up while services run. In demo mode the admin page has a switch that writes the file.
3. Isolation by key. location-service rejects pings outside the city boundary or for a disabled city. Redis keys include the city (`gf:geo:<city>`), dispatch searches only its own city, and realtime channels are per city (`gf:rt:<city>`). Customers and drivers cannot join a city channel (close code 4403).
4. Data. Hue has restaurants with menus and stock in the seed data, and its own road graph.
5. Evidence. See Section 5, E4 for Hue turned on with no code change. E4 counted 1 cross-city leak, so the isolation target was Not met (Section 5.4.6).

## B.2 Six-level Bloom's taxonomy defense bank

| Bloom's level | Expected examiner question | Model answer (evidence-backed) |
|---|---|---|
| 1. Remember | "What is latest-wins and which quality scenario does it serve?" | A performance tactic (bound the queue and drop superseded state): when a newer value for the same key arrives, the older one is not allowed to replace it. In FoodieGo it serves QA-06. A newer driver ping replaces the live position, and an older ping goes only to the trail. The design aims at a live map within 2,000 ms (p95). E1 measured 4,372 to 5,213 ms at p95 from 985 online drivers up (Not met). See Section 5, E1. |
| 2. Apply | "Show on your diagrams where the fencing token and the 120 s dead-zone grace are realised." | On `c4-l3-dispatch.png` and `seq-matching-offer.png`, dispatch-service takes a job under a lease, draws a token with `INCR` on `gf:fencing`, and sends it with the assignment call. order-service locks the order row and rejects a stale token with 409. On `state-machine.png` and `seq-gps-realtime.png`, a driver in PICKED_UP who loses signal keeps the trip for 120 seconds. Only after that does the system raise `DriverConnectionLost` for admin and customer. The order state does not change. |
| 3. Analyze | "What fails if we delete the reclaim sweeper, or the fencing-token check in order-service?" | Without the sweeper (500 ms, lease 2 s), jobs held by a killed dispatch instance stay leased to a dead owner and no offer is made. QA-08 (reclaim within 10 s) fails. See Section 5, E3. Without the token check, a stalled instance that wakes up can overwrite the assignment of the other instance and one order gets two drivers (RK-02, QA-03). |
| 4. Evaluate | "Why hybrid event-driven microservices with RabbitMQ and Redis, rather than a modular monolith or a Kafka rewrite?" | A modular monolith puts GPS traffic and money in one process, so stopping or overloading one stops the other (QA-06, QA-08). A Kafka rewrite is too much operation for three people in 15 weeks and breaks continuity with FoodieGo. The hybrid reuses RabbitMQ for the order saga with outbox and inbox, and Redis for geo search and pub/sub. The price is running two brokers (ADR-001, ADR-002, ADR-003). |
| 5. Create | "Traffic grows 10 times to 30,000 drivers (10,000 pings per second) and a third city, Ho Chi Minh City, is added. What changes?" | 1. Shard Redis by city (T4), one Redis per city. 2. Scale location-service and realtime-gateway out. Position and timestamp live in Redis, so location-service holds no state and replicas can sit behind the gateway. Partition WebSocket rooms by city and zone. 3. Give each city its own dispatch queue and consumer group, with its connection string in `config/cities.json`. 4. Finish the database split (R7) and add read replicas for order-service. 5. Move movement fan-out to Redis Streams if several consumers need history. 6. Raise or replace the per-IP limit at the gateway, which 30,000 drivers would hit. |
| 6. Code | "Explain the fencing token and the latest-wins code. Did AI write it, and what did the team change?" | dispatch-service draws a token (`INCR gf:fencing`) in `apps/dispatch-service/src/offers.js` and sends it with every call in `order-client.js`. In order-service, the assign, fail and requeue calls lock the order row and compare the stored `dispatch_fencing_token` with the presented one; a stale token is rejected with 409. In `apps/location-service/src/ingest.js`, a stale or duplicate ping goes only to the trail and does not move the position. AI drafted the first versions. The team changed three things: the token is checked in order-service against the database row, not only in Redis; the matcher re-checks a driver's status under the driver lock, because an accept may have set BUSY between the read and the lock; and the busy or free status is set by dispatch, never taken from the client, which fixed a prototype bug where bots overwrote BUSY. Tests for each are in the unit and end-to-end suites. |

# Appendix C. Team Member Contribution

| Member | Primary Roles | M1–M5 Deliverables Owned | Oral Defense Ownership | Contribution Weight (0.5–1.1) | Peer-Confirmed Status |
|---|---|---|---|---|---|
| Nguyễn Tấn Đức | Lead Architect & Prototype Lead | Constraints, load math, ASR-1..5, tactics, C4 L1/L2/L3 & Deployment views, ADR-001/003/006/008/009, ATAM v2 redesign, core services under apps/ | System synthesis, C4 views, ADR-008 fencing lock, ADR-009 coalescing, live architecture & 10x scaling Q&A | 1.0 (Balanced) | Confirmed by team |
| Nguyễn Văn Chinh | Requirements Owner & Documentation Owner | 00-kickoff, BG-01..05, 7 Stakeholders + Conflict Matrix, UC-01..10, Decree 13/2023, State Machine & Sequence narratives, ADR-002/004/007, R1–R10 table, 05/06 docs, .docx & .pptx compilation, ai-log.md curation | Business drivers, stakeholder conflicts, state machine actor guards, Decree 13/2023 retention (ADR-007), R1–R10 status | 1.0 (Balanced) | Confirmed by team |
| Nguyễn Thế Huy | QA/Test Lead & Prototype Co-Lead | QA-01..08 6-part scenarios, Utility Tree, ADR-005, tactics trade-off audit, ATAM risks RK-01..06, load generator and test suites under tests/ (Section 5), Section 5 test-suite table, chart verification | Live demo (docker compose stack and tests/e2e/demo.mjs), Exp 1–5 measured results, dispatcher failover & 45s offline sync walkthrough, unit test coverage | 1.0 (Balanced) | Confirmed by team |

(Weights sum to 3.0 across 3 members; all members cross-reviewed every file and practiced answering questions outside their primary domain.)

# Appendix D. SE 403 Pre-Submission Checklist

| # | SE 403 Mandatory Checklist Item (PDF pp. 10–11) | Status | Exact Repository Evidence |
|---|---|---|---|
| 1 | Every QA scenario has a numeric response measure and documented metric origin. | DONE | QA-01..QA-08 in Section 1 of this report (all 6 parts + Metric Origin column). |
| 2 | Every major pattern, tactic, and technology traces back to at least one ASR. | DONE | Tactics matrix in Section 2 of this report + ASR Traceability in ADR-001..ADR-009 (Section 3). |
| 3 | Every ADR evaluates at least 2 options and states negative consequences. | DONE | ADR-001 through ADR-009 in Section 3 (7 Accepted, 2 Superseded; each has >= 2 options + Positive & Negative Consequences). |
| 4 | All architecture views are consistent (names, arrows, protocols) and every diagram has a legend. | DONE | All 8 diagrams in docs/se403/figures/ share one legend and the exact container ports of the Docker stack (Section 2). |
| 5 | Prototype code structure maps directly to the Container/Component view. | DONE | Code-to-architecture table in Section 2 (apps/* and packages/* paths) and the stack description in Section 5. |
| 6 | Verification metrics are genuine measurements with environment description and reproduction steps. | DONE | Section 5, E1–E5 (results, charts, test-suite table and reproduction commands); evidence in docs/e2e-evidence/2026-12-09. |
| 7 | AI log is updated with non-empty "Kept / Modified / Rejected & Why" rationale. | DONE | Appendix A contains balanced entries (18 from M0–M5, 6 per member, plus the merge-phase entries) following the 3-Question Rule. |
| 8 | Every team member has read the entire submission and practiced presenting another member's section. | DONE | Cross-review logged in Appendix A and rehearsal plan in Section 6.6. |
| 9 | The team has practiced oral defense at least once (with AI devil's advocate or peer group). | DONE | Internal Devil's-Advocate review (PR-1..PR-4) in Section 4.5 + 6-level Bloom's Defense Bank in Appendix B. |
