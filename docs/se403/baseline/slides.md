<!-- Slide 1 -->
SOFTWARE ARCHITECTURE REVIEW · CMU-SE 403 · TOPIC 3
GoFood v2
Our food ordering platform FoodieGo, extended with live delivery and motorbike rides in Da Nang and Hue
Nguyễn Thế Huy · Nguyễn Văn Chinh · Nguyễn Tấn Đức

Notes:
Speaker: Chinh

Good morning. We are Nguyễn Tấn Đức, Nguyễn Thế Huy and Nguyễn Văn Chinh. FoodieGo, version 1, lets people order food online. GoFood, version 2, extends it into food delivery plus motorbike rides in Da Nang, then Hue. Lecturer: @ManNguyen.

<!-- Slide 2 -->
01 · TEAM
Team and roles
H
Nguyễn Thế Huy
Student ID 29211158907
Sub-architect · Test Lead
DevOps and Release Engineer · Frontend Developer. Automated and load testing; packaging and running the system.
C
Nguyễn Văn Chinh
Student ID 29211165254
Fullstack Developer · QA Engineer
Business Analyst · Documentation · Designer. Goals and use cases; UI and acceptance testing.
Đ
Nguyễn Tấn Đức
Student ID 29211156669
Team Leader · Lead Architect
Backend Developer · Product Owner. Scope and overall architecture; server services; quality review.
2

Notes:
Speaker: Chinh

Each member introduces their roles. Đức leads the team and the architecture. Huy leads testing and operations. Chinh covers analysis, quality assurance, design and documents.

<!-- Slide 3 -->
02 · PROBLEM STATEMENT
One order, four parties, several services
Customers, merchants, drivers and admins all act on the same order, while stock and payment live in separate services.
When a request is retried or a service fails, the order must stay correct: never duplicated, never lost, never oversold.
COORDINATION
Each order moves through seven states, driven by three different roles.
CORRECTNESS UNDER FAILURE
Retries, crashes and duplicate messages must not create a second order, a lost payment or negative stock.
MEAL-TIME PEAKS
Traffic gathers around lunch and dinner, so the system must scale and degrade gracefully.
3

Notes:
Speaker: Chinh

The hard part is not the screens. One order is touched by a customer, a restaurant, a driver and an administrator, while stock and payment live in separate services. The order has to stay correct even when something is retried or fails.

<!-- Slide 4 -->
02 · PROBLEM · FROM VERSION 1 TO VERSION 2
What version 1 does, and what version 2 adds
VERSION 1 · FOODIEGO
Ordering food on the web
Four web portals: customer, merchant, driver, admin
Restaurants, menus, reviews and vouchers
Cart, checkout, order tracking and delivery
Stock reservation, online payment and refunds
Monitoring, and CI with security checks
Left out on purpose: live GPS tracking of drivers and real-time updates to the screen. Native mobile apps, guest checkout, real payment contracts and cloud deployment were also out.
VERSION 2 · GOFOOD
Delivery and motorbike rides, live
A live map showing where drivers are
Orders matched to nearby drivers automatically
Prices that rise when demand outruns supply
Trips that survive a driver losing signal
A second city, Hue, added through a settings file
Chat and reviews kept apart from ordering
Version 1 also listed 10 open risks (R1 to R10) that version 2 sets out to close.
4

Notes:
Speaker: Chinh

Version 1 already handles checkout, stock and payment. Its report left live driver tracking and real-time push out of scope and listed ten open risks. Those two things are where version 2 starts.

<!-- Slide 5 -->
02 · PROBLEM · WHAT IS NEW AND HARD
Four problems that ordinary data entry does not have
LOCATION FLOOD
1,000 position updates a second
3,000 drivers each report every 3 seconds. Saved raw, that is 17.28 GB a day, too much for the main database.
TWO KINDS OF TRUTH
A map may lag, an order may not
Only the newest position matters, within 2 seconds on the map. Orders and rides must never be lost or contradict each other.
RACES
Two dispatchers, one order
At lunch about 800 orders arrive in 5 minutes. Without a safeguard, two dispatchers could give one order to two drivers.
WEAK NETWORKS
Signal drops and side features fail
A 45 second dead zone must not cancel a trip in progress. A crash in chat or reviews must not hurt ordering (at least 99.9% available).
5

Notes:
Speaker: Chinh

These are the reasons version 2 needs new design work: a flood of location data, two different consistency needs, dispatchers racing each other, and unreliable mobile networks.

<!-- Slide 6 -->
03 · DRIVERS · GOALS AND CONFLICTS
Business goals and three conflicts we had to settle
| Goal | What the business wants | How we measure it |
|---|---|---|
| BG-01 | One service for food delivery and motorbike rides in Da Nang | 3,000 drivers, 1,500 restaurants, live map within 2 s (p95) |
| BG-02 | Get through the lunch and dinner peaks | 800 orders in 5 min, matched within 10 s (p95), errors under 1% |
| BG-03 | Orders people can trust | No double assignment, no lost order, recovery within 10 s |
| BG-04 | Expand to Hue quickly | At most 1 engineering day, no code changes, no data leaks |
| BG-05 | Protect privacy, money and roles; close risks R1 to R10 | Every forged or unauthorized call rejected; Decree 13/2023 |
MAP VS. PRIVACY
People want a live map. Storing every position bloats the database and Decree 13 asks us to keep less.
We keep the latest position, sample active trips, and delete after 30 days.
DEAD ZONES VS. CLEAN-UP
Drivers need protection when signal drops. Dispatch wants abandoned orders cleared.
A driver search gives up after 120 s, but a trip already picked up gets 120 s of grace.
CHAT VS. CHECKOUT
People chat during trips, but a chat bug must not stall lunch checkout.
Chat and reviews run as a separate service behind a circuit breaker.
6

Notes:
Speaker: Chinh

Five goals, each with a number. Seven stakeholders pull in different directions; these are the three sharpest conflicts and how each was settled. p95 means 95 out of 100 cases are at least this fast. The project has no budget for licences.

<!-- Slide 7 -->
03 · DRIVERS · USE CASES (VERSION 1)
Five use cases shape the architecture
| ID | Use case | Why it is architecturally significant |
|---|---|---|
| v1-UC-01 | Place order (checkout) | Crosses order, restaurant and inventory services; needs idempotency, a price snapshot, an outbox and a saga. |
| v1-UC-02 | Pay online | External gateway; asynchronous webhook confirmation, signature check, reconciliation and refunds. |
| v1-UC-03 | Merchant accepts and prepares | Drives the order state machine and creates the delivery record. |
| v1-UC-04 | Driver accepts and delivers | Maps delivery states to order states; several actors update one order. |
| v1-UC-05 | Admin approves merchant or driver | Gates sign-in for two roles; role-based access control in identity-service. |
7

Notes:
Speaker: Chinh

These five were chosen because each crosses services or touches money or access rights. Codes starting with v1 belong to version 1.

We chose these five because each one either crosses service boundaries or touches money or access rights. Simpler features such as reviews or categories do not change the architecture.

<!-- Slide 8 -->
03 · DRIVERS · QUALITY ATTRIBUTES
What "good" means, in numbers
QA-01 · PEAK
Lunch rush
800 orders in 5 minutes
Matched within 10 s (p95), errors under 1%
QA-02 · DEAD ZONE
Signal lost mid-trip
Driver offline 45 s after pickup
0 lost, 0 early cancels, back in sync within 5 s
QA-03 · RACE
Two dispatchers
Both try to take the same order
Never assigned twice
QA-04 · NEW CITY
Adding Hue
New city through a settings file
At most 1 day, no code changes, no leaks
QA-06 · LIVE MAP
3,000 drivers
1,000 position updates a second
Map updated within 2 s (p95)
These five are rated high importance and high difficulty. QA-05 (chat crash), QA-07 (forged calls) and QA-08 (dispatcher killed) are in the appendix.
8

Notes:
Speaker: Chinh

Each scenario follows the six-part form and has a number we can test. Đức takes over from slide 10.

<!-- Slide 9 -->
03 · DRIVERS · CONSTRAINTS
Constraints we design around
TECHNICAL
TC-01 · pnpm monorepo, shared @foodiego/* libraries
TC-02 · React 19 + Vite single-page app
TC-03 · Node.js 20 + Express microservices
TC-04 · PostgreSQL 15, Redis 7, RabbitMQ 3
TC-05 · Docker Compose on one host
BUSINESS AND LEGAL
BC-01 · MVP scope, no over-engineering
BC-02 · Backend is the single source of truth
BC-03 · No guest checkout (PDR-001)
BC-04 · One semester, open-source stack only
BC-05 · No contract with a real payment provider
Decree 13/2023 on personal data protection
9
Version 2 keeps these and adds: no budget for licences, and location data minimised and deleted after 30 days (Decree 13/2023).

Notes:
Speaker: Chinh

The database and the message broker are separate systems, so we need a safe way to keep them in step (an outbox on the sending side and an inbox on the receiving side). There is no contract with a real payment company, so payment uses a mock gateway.

<!-- Slide 10 -->
04 · ARCHITECTURE · STYLE
Why we kept the core and added a fast lane
| What matters | A: one big program | B: rewrite on Kafka | C: keep core, add fast lane (chosen) |
|---|---|---|---|
| Lunch burst and 1,000 positions a second | Weak: everything shares one processor loop | Strong, but heavy to operate | Strong: separate lane for movement data |
| Recover within 10 s after a crash | Poor: a full restart loses state | Strong, needs tuning | Strong: dispatchers keep no state |
| Isolate chat; add Hue | Weak: a chat crash takes all down | Strong, many services to run | Strong: chat isolated, city settings file |
| 3 people, 15 weeks | Misses the targets at peak | Unrealistic | Best fit: reuses version 1 |
ORDER LANE · RABBITMQ (FROM VERSION 1)
Orders, stock and payment messages. Each is delivered at least once and duplicates are ignored. Losing one is not allowed.
MOVEMENT LANE · REDIS (NEW)
Driver positions, matches, status and price changes. For positions only the newest one counts.
10

Notes:
Speaker: Đức

A rewrite is too much for three people in fifteen weeks, and one big program fails under the location flood. We keep RabbitMQ for orders and use Redis, already deployed, for movement data. Decision records ADR-001 and ADR-009.

<!-- Slide 11 -->
04 · ARCHITECTURE · SYSTEM CONTEXT
FoodieGo and the world around it
4 human actors
Customer, merchant, driver and admin share one web SPA.
1 external system at run time
The payment gateway: we call authorize or refund, it calls back with a signed webhook.
Development time only
GitHub Actions and SonarQube build, test and scan the code.
11
Version 2 also uses outside map images and a text or push message service (see appendix).

Notes:
Speaker: Đức

Four kinds of people use the system through the web. At run time the one outside dependency of version 1 is the payment gateway. Version 2 adds map tiles and SMS or push alerts.

Grey double arrows are synchronous request and response. The payment gateway is the only runtime dependency outside our control, which is why the webhook path gets its own security scenario later.

<!-- Slide 12 -->
04 · ARCHITECTURE · BUILDING BLOCKS
The building blocks, with new ones marked
Kept from version 1
Web app, API gateway, identity, restaurant, order, inventory and payment services; PostgreSQL, RabbitMQ, Redis.
New: movement
Location service, two dispatchers and a live-update gateway with a map.
New: chat and reviews
A separate service, so its failures do not reach ordering.
Reading the picture
Teal marks what is new. Grey lines are direct calls, blue lines data, orange dashes messages.
12

Notes:
Speaker: Đức

Boxes marked NEW v2 are additions. On Windows without Docker, a small store of our own on port 4000 stands in for Redis.

<!-- Slide 13 -->
04 · ARCHITECTURE · MESSAGES
How the blocks talk to each other
One mailbox per listener
Each service has its own durable queue. An inbox table drops messages delivered twice.
Retry, then set aside
Passing errors are retried. Permanent ones go to a dead-letter queue to be replayed.
Gaps in version 1 (red)
Two messages had no sender or no receiver. Both are now connected.
Version 2 adds a fast lane
Positions go through Redis. Urgent messages such as "driver matched" skip the position queue.
13

Notes:
Speaker: Đức

The picture shows version 1. The red arrows are why the payment branch was not connected end to end; we return to them under risks. Both messages are now connected in FoodieGo and covered by tests.

<!-- Slide 14 -->
04 · ARCHITECTURE · MATCHING
Matching an order without giving it to two drivers
1. Both dispatchers try
Two copies of the dispatcher compete for the same order.
2. The winner gets a ticket
Each lock carries a number that only goes up (a fencing token).
3. Old tickets are refused
A slow dispatcher that wakes up late is rejected, so the order is assigned once.
4. Search widens
Nearby drivers within 2 km, then 5, then 8. The customer is told at once.
14

Notes:
Speaker: Đức

Decision record ADR-008. The write checks both the order version and the fencing token. A loser or a stale dispatcher gets a 409 answer and stops cleanly. If a dispatcher dies, another reclaims its work within 10 seconds.

<!-- Slide 15 -->
04 · ARCHITECTURE · LOST SIGNAL
A driver drives into a 45 second dead zone
Normal running
3,000 drivers report every 3 seconds. Outdated positions are dropped.
Signal is lost
A trip already picked up stays alive for 120 seconds of grace.
Signal returns
The phone retries, then sends the positions it stored while offline.
Measured
In the prototype the catch-up took 8 ms; the target was 5 s.
15

Notes:
Speaker: Đức

Decision record ADR-009: only the newest position wins, while control messages are sent immediately. The grace window is more than twice the 45 second blackout.

<!-- Slide 16 -->
04 · ARCHITECTURE · ORDER LIFE
The life of one order or ride
One path for both
Version 1 had nine states. Food and rides now share seven, from created to delivered, cancelled or failed.
Old faults addressed
No more undefined RESERVED state (R1); an order may go to failed (R2); errors are passed on (R9).
Roles are enforced
Driver search starts when the restaurant accepts. After that the customer can no longer cancel.
Time limits
Searching 120 s, assigned 900 s, picked up 3,600 s.
16

Notes:
Speaker: Đức

A forbidden role gets a 403 answer; changing an order after delivery gets 409. A customer who tries to cancel after the restaurant has accepted also gets 409. During pickup the driver has 120,000 ms of offline grace. FoodieGo now has the restaurant step. The prototype has no restaurant screen, so there the driver search starts right after payment. The three time limits run in the prototype; FoodieGo itself only fails orders left in created for 30 minutes.

<!-- Slide 17 -->
04 · ARCHITECTURE · DEPLOYMENT
Where it runs, and how Hue is added
Version 1: one machine
Everything runs with Docker on a single host, with monitoring built in.
Planned for production
Secure entry point, dispatchers per city, standby copies of Redis, RabbitMQ and PostgreSQL.
Prototype, two ways
With Docker and Redis, or directly on Windows with our own stand-in store.
Adding Hue
A new entry in cities.json: map bounds, base fare 14,000 VND, search radius. Data stays separated by city.
17

Notes:
Speaker: Đức

Decision record ADR-006. Each city has its own bounds check, driver index, dispatch scope and live-update room.

The allocation view also covers the repository structure and the CI/CD pipeline, which are in the SAD. For production we would add TLS at the edge, a load balancer and a database replica.

<!-- Slide 18 -->
05 · RISKS · VERSION 1
What our review of version 1 found
1 · ORDER FLOW
Orders can get stuck
Handlers fail on stock and payment results, so orders stay pending. Some undo commands have no receiver (R1 to R5).
2 · SHARED PARTS
Single points of failure
One database and one machine. Services are tied together through the database and cannot be released separately (R7).
3 · SECURITY AND CARE
Not ready for real users
No encryption in transit, default passwords, the entry point does not check logins, no alerts and no backups (R8, R10).
| Choice in version 1 | What it gives | What it costs |
|---|---|---|
| One shared database | Simple to run; safe message hand-off | If it fails, everything fails |
| Services react to each other’s messages | Ordering continues during outages | Results arrive later; harder to trace |
| Menus cached for 5 minutes | Fast menus at meal times | A menu can be 5 minutes old |
Found sound: signed payment notices, no double sending of messages, swappable payment providers, no duplicate orders on retry.
18

Notes:
Speaker: Đức

We ran a lightweight ATAM review inside the team. The first group threatens the most important promise: no lost or duplicate orders. Checkout re-reads prices, so a cached menu never changes the total.

Risks are decisions or gaps that put a high-priority scenario at risk; non-risks are decisions we checked and found sound. The R numbers match Appendix A of the Software Architecture Document, where each risk points to the exact file in the code.

<!-- Slide 19 -->
05 · RISKS · VERSION 2
How version 2 answers these risks
| Risk | Weakness | Version 2 answer |
|---|---|---|
| RK-01 (high) | A long queue of positions could delay the live map beyond 2 s | Newest position wins; control messages have their own lane |
| RK-02 (high) | A simple lock could let a paused dispatcher assign an order twice | Numbered locks, version check, and a sweep every 400 ms |
| RK-03 (medium) | A 30 minute timeout could mishandle a 45 s signal drop | 120 s of grace and ordered catch-up within 5 s |
| RK-04 (medium) | A bad city settings file could corrupt boundaries | The file is checked strictly at start-up |
R1 TO R6, R8, R9 · FIXED AND TESTED
One order path with no RESERVED state; payment, refund and stock release connected end to end (R1 to R6). Login check at the entry point and signed payment notices (R8). Errors passed on (R9).
R7, R10 · STILL OPEN
Chat and reviews have their own database area; the other services still share one (R7). Encryption, backups, alerts and the 30 day data limit exist only as a design (R10).
19

Notes:
Speaker: Đức

Decision records ADR-009 replaces ADR-002, and ADR-008 replaces ADR-005. The R1 to R10 status describes FoodieGo as it is now: 112 API tests passed against the running system. Default passwords remain in the development Compose file. Huy takes over from slide 20.

<!-- Slide 20 -->
06 · DEMO · FOODIEGO TODAY
One order passes through four people
1 · CUSTOMER
Chooses food and checks out
2 · MERCHANT
Accepts or rejects the order
3 · DRIVER
Accepts, picks up and delivers
4 · ADMIN
Approves accounts, watches the system
20

Notes:
Speaker: Huy

Start the system before the talk with docker compose up -d --build. On the demo laptop the web app is on port 8080, the API on 3000 and RabbitMQ on 15672. After checkout the order is CREATED. The restaurant accepts, and only then does the driver search start (SEARCHING_DRIVER). The customer can cancel only before the restaurant accepts. Payment uses the mock gateway and takes about 3 seconds to confirm. For an automatic run in four windows: node tests/e2e/demo.mjs. It also stops the chat service and shows that ordering still works. If the live demo fails, use the all-screens slide in the appendix.

<!-- Slide 21 -->
06 · DEMO · VERSION 2
Live map: 600 simulated drivers in Da Nang
What you see
Each dot is a simulated driver. The top bar shows drivers, messages per second and map delay.
Switch city
Change between Da Nang and Hue and send a burst of test orders.
Fail on purpose
With Docker, stop one dispatcher; the other takes over its work within 10 s.
About this picture
Taken from the running prototype. Simulated drivers are now kept to a rough outline of the land.
21

Notes:
Speaker: Huy

Run: cd gofood-se403-v2fix, then node src/run-native.mjs, then open http://localhost:4004. If FoodieGo is running on the same laptop, set GOFOOD_PORT_OFFSET=100 first; the map address stays the same. With Docker: docker compose up --build; to show failover: docker stop gofood-dispatcher-1. We have not run the Docker version on this laptop, so prefer the native one.

Use the gofood-se403-v2fix folder: the older gofood-se403 folder still has the browser connection bug. If the counters stay at 0, reload the page. The map and automatic matching run in the prototype; in FoodieGo drivers accept orders themselves.

<!-- Slide 22 -->
07 · RESULTS · MEASURED
What we measured on the prototype
| Experiment | Target | Measured | Result |
|---|---|---|---|
| Position flood (QA-06): burst of 6,000 updates in 0.09 s from 3,000 drivers | At least 1,000 a second; map within 2,000 ms (p95) | 64,516 a second during the burst; map 58 ms (p95) | Pass |
| Lunch rush and roles (QA-01, QA-07) | Match within 10 s (p95); errors under 1% | 800 of 800 orders, matched in 1,482 ms (p95); price rise up to 2.25x; 300 of 300 forged or wrong-role calls refused | Pass |
| Race and crash (QA-03, QA-08) | No double assignment; take over within 10,000 ms | 100 races, none doubled; after a forced kill 60 of 60 orders done, takeover 2,355 ms | Pass |
| Lost signal and Hue (QA-02, QA-04) | No cancels; catch up within 5 s; no leaks | 45,010 ms offline, trip kept, 15 points caught up in 6 ms; Hue 50 of 50, no leaks | Pass |
| Chat crash (QA-05): chat killed at order 500 of 1,000 | At least 99.9% of orders succeed | 1,000 of 1,000 orders succeeded; chat answered "unavailable" in 4.58 ms (p95) | Pass |
Measured on one laptop (Core i5-12450H, 12 threads, Node.js v24.21.0) with the prototype’s own test client. Source: qa-verification-results.json.
22

Notes:
Speaker: Huy

These come from one run of node src/simulator/verify-qa.mjs. The 64,516 figure is the speed during a short burst, not a rate the system was shown to sustain. The security check sent 100 forged, stale or replayed payment notices and 200 calls with a bad login or wrong role. All were refused and no data changed. Measured on 5 December 2026 on the GoFood prototype, not on FoodieGo.

<!-- Slide 23 -->
07 · RESULTS · LESSONS
What testing taught us, and how we used AI
A BUG FOUND BY TESTING
A lock that outlived its job
We killed a dispatcher on purpose. Its lock lasted 5 s but the work was handed on after 2 s, so the second dispatcher was blocked.
We made the lock shorter than the hand-over time. In the latest run recovery took 2,355 ms.
IF WE STARTED AGAIN
Three changes
Use numbered locks from the second milestone.
Agree the storage interface up front.
Split the version 1 database into separate areas early.
USING AI RESPONSIBLY
18 logged decisions
Six per member, each saying what we kept, changed or rejected, and why.
Rejected: a full Kafka rewrite, storing every raw position for a day, extra outside libraries, faked timers and invented chart data.
23

Notes:
Speaker: Huy

The 18 entries are in ai-log.md. Members reviewed each other’s work and ran the verification script. The prototype uses Node.js v24 with no outside packages, and 51 of 51 tests passed.

<!-- Slide 24 -->
08 · Q&A
Thank you
Questions about the architecture, the review results or the demo?
Nguyễn Thế Huy · Nguyễn Văn Chinh · Nguyễn Tấn Đức
24

Notes:
Speaker: All

Thank you. We have the architecture report, the diagram sources, the decision records, the prototype and the test results.

<!-- Slide 25 -->
APPENDIX · CONTEXT (VERSION 2)
GoFood and the world around it
A1

Notes:
Appendix. Version 2 context: customers, drivers, merchants and admins; payment provider, map tiles, SMS or push gateway.

<!-- Slide 26 -->
APPENDIX · CODE LAYERS (VERSION 1)
Module view: layers inside order-service
Grey: intended layering · Blue: data access · Red dashed: today’s code skips a layer (for example the saga timeout worker writes SQL directly)
A2

Notes:
Appendix. order-service holds the saga, so we document its layers. Calls should only go downward: routes, services, repositories, data. The red dashed arrows are real shortcuts in the code; they make schema changes touch more files and are listed as technical debt.

<!-- Slide 27 -->
APPENDIX · UTILITY TREE (VERSION 1)
Utility tree: what “good” means for FoodieGo
| Quality attribute | Refinement | Scenario | (I, D) |
|---|---|---|---|
| Reliability | Data integrity | Checkout sent 5× in 2 s → exactly one order (v1-QA-01) | (H, M) |
| Availability | Fault isolation | Inventory down 5 min → checkouts still accepted (v1-QA-03) | (H, M) |
| Security | Payment integrity | Forged or replayed webhook → rejected, no change (v1-QA-02) | (H, L) |
| Performance | Latency | 200 users edit carts → p95 under 100 ms (v1-QA-04) | (M, M) |
| Modifiability | New provider | Add a payment provider without editing the domain service | (M, L) |
| Scalability | Multiple instances | Two outbox dispatchers → no event published twice | (M, M) |
(Importance, Difficulty): H = high, M = medium, L = low, as rated by the team. The three (H, ·) scenarios were analysed first.
A3

Notes:
Appendix. Codes starting with v1 belong to version 1. The root of the tree is overall utility. Each leaf is a concrete scenario with the team’s rating of its importance to the business and the difficulty of achieving it. We analysed the high-importance scenarios first.

<!-- Slide 28 -->
APPENDIX · UTILITY TREE (VERSION 2)
All eight quality scenarios
A4

Notes:
Appendix. QA-05: chat service fails at peak, ordering stays at least 99.9% available. QA-07: forged or wrong-role calls all rejected. QA-08: one of two dispatchers killed, work reclaimed within 10 s.

<!-- Slide 29 -->
APPENDIX · INSIDE THE DISPATCHER
The parts of the matching service
A5

Notes:
Appendix. City settings manager, surge calculator, matching engine over 2, 5 and 8 km, fencing-token lock manager, state machine, lease reclaim sweeper every 400 ms, timeout sweeper with 120,000 ms offline grace.

<!-- Slide 30 -->
APPENDIX · MEASUREMENT CHARTS
Charts from the verification run
A6

Notes:
Appendix. Charts generated from the same verification results as slide 22.

<!-- Slide 31 -->
APPENDIX · ALL SCREENS (VERSION 1)
31 screens across four portals
Customer · 10
Merchant · 6
Driver · 7
Admin · 8
In capture order, left to right, top to bottom.
A7

Notes:
Appendix. Backup if the live demo fails. Use this slide as a backup if the live demo fails: every screen of the four portals, from login to support tickets, captured from the running system.

<!-- Slide 32 -->
APPENDIX · CODE TO DESIGN
Where each building block lives in the code
| File under src/ | Building block | What it takes care of |
|---|---|---|
| broker-geo-store/engine.mjs | Store (port 4000) | Driver index per city, numbered locks, work queue |
| location-service/server.mjs | Location service (4001) | Newest position wins; map bounds check |
| dispatch-matching-service/server.mjs | Dispatchers (4002, 4003) | 2, 5, 8 km matching, price rise above 1.5, reclaim every 400 ms |
| realtime-gateway/server.mjs | Live gateway (4004) | Browser live updates, one room per city, map |
| config/city-loader.mjs, cities.json | City settings | Reload within 1 s; Da Nang and Hue kept apart |
| shared/state-machine.mjs | Order life | 7 states, role checks, 120 s offline grace |
| api-gateway, order-, inventory-, payment-service | Orders, payment (3000, 3003-5) | Login check, payment flow, refunds, signed notices |
| chat-review-service/server.mjs | Chat and reviews (3006) | Kept apart: ordering works when it is down |
| shared/store-adapter.mjs, redis-resp.mjs | Storage switch | Own store or Redis |
| simulator/verify-qa.mjs, driver simulator | Test harness | The five experiments, forced kill, 45 s offline hold |
Node.js v24.21.0 with no outside packages. node --test src/tests/*.test.mjs: 51 of 51 tests passed (4.2 s).
A8

Notes:
Appendix. Tests cover city isolation, the state machine, the store and locks, the WebSocket server, the payment flow, the gateway, login tokens and signed payment notices.
