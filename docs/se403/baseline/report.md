DUY TAN UNIVERSITY

INTERNATIONAL SCHOOL

CMU-SE 403: SOFTWARE ARCHITECTURE  ·  TOPIC 3 (GOFOOD)

FoodieGo v1 → GoFood v2

Supplementary Software Architecture Document

Real-Time Food Delivery & Motorbike Ride-Hailing Platform
(Da Nang Launch → Hue Expansion)

Team members:	Nguyễn Tấn Đức

Nguyễn Văn Chinh

Nguyễn Thế Huy

Da Nang, December 2026

DOCUMENT CONTROL & BASELINE LINEAGE

| Attribute | Specification |
|---|---|
| Course & Topic | CMU-SE 403: Software Architecture — Topic 3: GoFood |
| Lecturer | @ManNguyen |
| Baseline Reference | FoodieGo.docx — FoodieGo Software Architecture Document (SAD) v1.0 (25/11/2026) |
| Document Version | Version 2.0 (Supplementary Extension & M0–M5 Verification Package) |
| Release Date | 2026-12-02, revised 2026-12-08 |
| Language | 100% English (consistent with FoodieGo.docx baseline) |
| Prototype Repository | gofood-se403-v2fix/ (Dual-Mode Node.js v24 ES Modules + Docker Compose); integrated product: FoodieGo/, branch feat/v2-update |

PROJECT TEAM & SE 403 ROLE COVERAGE (3 MEMBERS ACROSS 5 ROLES)

| Team Member | Assigned SE 403 Roles | Primary Ownership |
|---|---|---|
| Nguyễn Tấn Đức | Lead Architect & Prototype Lead | Constraints, load math, ASR-1..5, tactics, C4 L1/L2/L3 & Deployment views, ADR-001/003/006/008/009, ATAM v2 redesign, core src/ mobility services |
| Nguyễn Văn Chinh | Requirements Owner & Documentation Owner | Stage 0 assumptions, BG-01..05, 7 Stakeholders + conflicts, UC-01..10, Decree 13/2023, State Machine & Sequence narratives, ADR-002/004/007, R1–R10 closure, Report & Deck |
| Nguyễn Thế Huy | QA/Test Lead & Prototype Co-Lead | QA-01..08 6-part scenarios, Utility Tree, ADR-005, ATAM risks RK-01..06, driver-simulator.mjs, verify-qa.mjs, 51/51 unit tests, M4 telemetry & charts |

| Scope & Zero-Fabrication Verification Pledge This Supplementary Architecture Report extends our team's 39-page baseline FoodieGo.docx (SAD v1.0) without discarding its core REST/RabbitMQ microservices (:3000–:3005). It documents the complete M0–M5 SE 403 engineering lifecycle: Architectural Drivers (QA-01..08), Architecture Design v1 & 9 ADRs (ADR-001..009), Shortened ATAM v1 → v2 hardening (RK-01..06), FoodieGo R1–R10 reconciliation, and genuine runtime telemetry measured on Node.js v24.21.0 on 2026-12-05 (allPassed: true). |
|---|

# Document Roadmap & FoodieGo v1 Cross-Reference Matrix

To preserve full continuity between FoodieGo v1.0 (FoodieGo.docx, Sections 1–11 & Appendix A) and GoFood v2.0, the table below maps every baseline SAD section to its corresponding extension, risk reconciliation, or new architectural artifact in this supplementary report.

| FoodieGo.docx Section | Baseline Scope (v1.0) | GoFood v2.0 Supplementary Section | Key Deltas & Reconciled Artifacts |
|---|---|---|---|
| Sec. 1–2: Introduction & Representation | Food ordering scope; polling & GPS explicitly out of scope (Sec. 1.2) | Section 0 (Stage 0) & Section 2 (Views) | Adds live GPS (1,000 msg/s), WebSocket tracking, ride-hailing, and ASM-01..10. |
| Sec. 3: Architectural Goals & Constraints | v1 quality goals (QA-01..02) and constraints (TC-01..04, BC-01..05, Decree 13) | Section 1 (M1 Drivers & Utility Tree) | Expands to BG-01..05, 7 Stakeholders, UC-01..10, load math (17.28 GB/day), and QA-01..08. |
| Sec. 4: Use-Case View | UC-01..05 (food checkout, payment, prep, delivery, admin) | Section 1.3 (UC-01..10) | Extends UC-01..05 (R1–R6, R8, R9 fixes) and adds UC-06..10 (rides, GPS stream, surge, chat, failover). |
| Sec. 5: Logical View | API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005, FSM | Section 2 (M2 Views) & Section 3 (ADR-001..009) | Adds :4000–:4004, :3006 (chat-review), unified Order/Ride FSM, and C4 L1/L2/L3 diagrams. |
| Sec. 6: Process View | PostgreSQL 15, RabbitMQ 3 Outbox/Inbox (Fig. 12), DLQ replay | Section 2.3 / 2.5 & ADR-002/008/009 | Separates RabbitMQ Transactional Plane from Redis Mobility Plane + fencing-token CAS. |
| Sec. 7: Deployment View | Single-host Docker Compose + Nginx + PostgreSQL/RabbitMQ/Redis | Section 2.6 (Figure 6) & Section 5.1 | Multi-city Production Topology (danang/hue) + Dual-Mode Prototype (Native vs. Docker). |
| Sec. 8–9: Data & Implementation Views | Shared PostgreSQL (R7), pnpm monorepo (@foodiego/*) | Section 3 (ADR-003, ADR-007) & Section 5.3 | Hot Redis GEO (< 1 MB) + 30-day sampled breadcrumbs; src/-to-C4 mapping. |
| Sec. 10–11: Size, Performance & Security | 5,000 orders/day baseline; HMAC-SHA256 & JWT/RBAC rules | Section 4 (ATAM) & Section 5 (M4 QA) | Verified 64,516 msg/s burst, 58 ms p95 WS, 1,482 ms p95 match, 2,355 ms failover, 1,000/1,000 orders during a chat crash, 300/300 forged or wrong-role calls rejected. |
| Appendix A: Known Risks (R1–R10) | 10 unresolved baseline risks (RESERVED, missing PaymentRequested, etc.) | Section 4.3 (R1–R10 Reconciliation) | Fixes R1–R6, R8 and R9 in code with automated tests. R7 is partly addressed; R10 is design only (ADR-007). |

## Supplementary Report Table of Contents

| Section | Title | Primary Source & Milestone |
|---|---|---|
| Section 0 | Stage 0: Project Kickoff, Team Roles & Architectural Assumptions (ASM-01..10) | docs/00-kickoff-team-assumptions.md |
| Section 1 | Milestone 1: Architectural Drivers, Load Math, QA-01..08 & Utility Tree | docs/01-architectural-drivers.md + Figure 1 |
| Section 2 | Milestone 2: Architecture Design v1, Tactics, Comparisons, FSM & Views | docs/02-architecture-design-v1.md + Figures 2–8 |
| Section 3 | Architecture Decision Records (ADR-001 through ADR-009) | adr/ADR-001.md .. ADR-009.md |
| Section 4 | Milestone 3: Shortened ATAM Evaluation, v2 Evolution & R1–R10 Closure | docs/03-atam-evaluation-and-v2.md |
| Section 5 | Milestone 4: Dual-Mode Prototype & Genuine Measured QA Evidence | docs/04-prototype-and-qa-verification.md + JSON + Figures 9–10 |
| Section 6 | Milestone 5: Lessons Learned, Bug Postmortem & Presentation Strategy | docs/05-lessons-defense-checklist.md & docs/06 |
| Appendix A | Mandatory 3-Member AI Usage Log (18 Entries, 3-Question Rule) | ai-log.md |
| Appendix B | Oral Defense Q&A Bank (3 Mandatory GoFood + 6 Bloom's Levels) | docs/05-lessons-defense-checklist.md |
| Appendix C | Team Member Contribution Evaluation Matrix | docs/05-lessons-defense-checklist.md |
| Appendix D | SE 403 Pre-Submission Checklist (9/9 Verified) | docs/05-lessons-defense-checklist.md |

# Section 0. Stage 0: Project Kickoff, Team Roles & Architectural Assumptions

## 1. Team Organization & Role Mapping

Although the CMU-SE 403 project specification assumes 4–5 members covering 5 standard architecture roles, our team operates with 3 members who share coverage across all 5 SE 403 roles and collaborate across every milestone (M0–M5). Every member is accountable for understanding and defending all architectural views, ADRs, ATAM trade-offs, and prototype code during oral defense.

### 1.1 Team Role & Milestone Responsibility Matrix

| Team Member | Primary SE 403 Roles | M0 (Kickoff) | M1 (Drivers) | M2 (Design v1 & Views) | M3 (ATAM & v2) | M4 (Prototype & QA) | M5 (Final SAD & Defense) |
|---|---|---|---|---|---|---|---|
| Nguyễn Tấn Đức | Lead Architect & Prototype Lead | Repo architecture setup, baseline FoodieGo v1 audit | Constraints, location load math, ASR prioritization (ASR-1..ASR-5) | Architectural style selection, tactics mapping, C4 L1/L2/L3 & Deployment views, ADR-001, ADR-003, ADR-006, ADR-008, ADR-009 | ATAM evaluation lead (sensitivity/trade-off points), v1 → v2 redesign (RK-01..RK-03) | Core Node.js prototype (broker-geo-store, location-service, dispatch-matching-service, realtime-gateway) | System synthesis, live architecture demo, creative "10x scale" defense |
| Nguyễn Văn Chinh | Requirements Owner & Documentation Owner | Unified 5-sentence summary, 10 clarification Qs, ASM-01..ASM-10 | Business goals (BG-01..BG-05), 7 Stakeholders + Conflict Matrix, UC-01..UC-10, Decree 13/2023 analysis | Sequence & State Machine narratives, ADR-002, ADR-004, ADR-007 | FoodieGo v1 R1–R10 reconciliation, peer review record, v2 documentation updates | Verification documentation (docs/04), AI usage log curation (ai-log.md) | Supplementary .docx report, M5 .pptx deck, docs/05, docs/06, defense Q&A |
| Nguyễn Thế Huy | QA/Test Lead & Prototype Co-Lead | Test strategy & quality gate rules (FoodieGo.docx Sec. 11.4 baseline) | 6-part QA Scenarios (QA-01..QA-08), metric origins, Utility Tree (H,H) ranking | Tactics negative-impact audit, ADR-005, diagram legend & protocol verification | ATAM risk discovery (RK-01..RK-06) & failure-mode walkthrough | driver-simulator, verify-qa.mjs, unit/integration tests, real telemetry capture & chart generation | QA evidence defense, failure-injection explanation, cross-member code walkthrough |

### 1.2 Role Accountability Verification

| Self-Check Question: Which deliverables is my role accountable for at each milestone? •	Nguyễn Tấn Đức (Lead Architect & Prototype Lead): Owns end-to-end architectural consistency between FoodieGo v1 and GoFood v2, owns tactic/style rationales and core mobility/matching ADRs (ADR-001, ADR-003, ADR-006, ADR-008, ADR-009), leads the ATAM v2 refactoring (RK-01, RK-02), and leads the Node.js v24 prototype implementation. •	Nguyễn Văn Chinh (Requirements Owner & Documentation Owner): Owns traceability from Business Goals and Stakeholders through Use Cases and Constraints into ADRs (ADR-002, ADR-004, ADR-007), maintains the FoodieGo R1–R10 reconciliation matrix, ensures 100% diagram-to-text consistency, and compiles the final Supplementary .docx Report and M5 .pptx deck. •	Nguyễn Thế Huy (QA/Test Lead & Prototype Co-Lead): Owns measurable 6-part QA Scenarios (QA-01..QA-08), Utility Tree prioritization, ADR-005, ATAM risk verification, the 500–3,000 driver load simulator, fault-injection scripts (hard-kill dispatcher & 45s offline reconnect), and genuine measured telemetry in docs/verification/qa-verification-results.json. |
|---|

## 2. Unified Problem Understanding

### 2.1 Unified 5-Sentence Problem Summary

1.	GoFood extends our team's baseline online food ordering platform (FoodieGo v1.0, FoodieGo.docx) into a combined real-time food delivery and motorbike ride-hailing platform serving Da Nang at launch with 3,000 concurrent active drivers and 1,500 partner restaurants, scaling out seamlessly to Hue (hue).

2.	While FoodieGo v1 already provides core REST/RabbitMQ microservices (API Gateway, Identity, Restaurant, Order, Inventory, Payment) over PostgreSQL 15, Redis 7, and RabbitMQ 3 (FoodieGo.docx Section 5.1, Table 10), it explicitly places real-time WebSocket push and live driver GPS tracking out of scope (Section 1.2) and exhibits 10 unresolved architectural/implementation risks (R1–R10) in Appendix A.

3.	GoFood v2 closes the order-flow and security gaps (R7 and R10 remain open, see Section 4.3) and introduces a dedicated Mobility & Real-Time Plane (location-service, horizontally scaled dispatch-matching-service, realtime-gateway, and Redis 7 GEO/Streams/PubSub) alongside a fault-isolated chat-review-service.

4.	The central architectural challenge is balancing high-throughput, low-latency ephemeral GPS ingestion (3,000 drivers × 1 ping/3s = 1,000 msg/s, ≤ 2s map display) against strict distributed consistency for order/ride matching (zero double-assignments under concurrent dispatchers and zero lost trips during 45s driver cellular drops).

5.	We validate the resulting Architecture v2 through a shortened ATAM evaluation and a dual-mode runnable Node.js v24 prototype (Native Windows Multi-Process Mode and Docker Compose Mode) that records genuine measured telemetry against quantitative Quality Attribute Scenarios.

### 2.2 Why GoFood Is Architecturally Harder Than a Standard CRUD Application

A standard CRUD application handles low-concurrency request/response mutations backed by a single relational database. GoFood introduces five structural complexities that break naive CRUD designs:

1.	High-Frequency Geospatial Stream Ingestion vs. Relational Storage: Storing 3,000 drivers × 1 GPS update every 3 seconds (1,000 msg/s, ~17.28 GB/day raw if retained 24h) in PostgreSQL and running full-table Haversine distance scans saturates disk I/O and connection pools (max_connections=1000 shared across all FoodieGo services in FoodieGo.docx Section 10). GoFood must separate ephemeral hot geospatial state (Redis GEO) from transactional relational state (PostgreSQL).

2.	Asymmetric Consistency Models Across Planes: Driver GPS coordinates (LocationUpdated) require latest-wins / eventual consistency (dropping stale intermediate pings under backpressure is desirable), whereas order/ride transitions (SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED) require strict single-winner linearizability and idempotent delivery. Using one broker configuration or database pattern for both planes creates either data corruption or broker head-of-line blocking.

3.	Distributed Race Conditions Under Horizontal Scaling: Running two or more dispatch-matching-service replicas (dispatcher-1 :4002, dispatcher-2 :4003) to survive process crashes and absorb 800-order/5-min lunch peaks introduces split-brain matching races where two dispatchers simultaneously assign the same order to different drivers unless guarded by fencing-token leases and conditional compare-and-set (CAS) transitions.

4.	Unreliable Mobile Edge Connectivity: Motorbike drivers operate in urban tunnels, elevators, and congested cellular cells in Da Nang and Hue. A naive server timeout that immediately cancels or reassigns an order after 30–45 seconds of silence causes ghost trips and driver disputes; GoFood requires explicit state-dependent grace windows (DRIVER_OFFLINE_GRACE_MS = 120000 >> 45s) and sequence-ordered client reconnect buffering.

5.	Failure Isolation & Multi-City Extensibility Without Code Forks: Auxiliary social features (chat-review-service :3006) must fail independently without bringing down core food ordering (>= 99.9% peak availability), and expanding from danang to hue must partition geospatial indexes, surge zones, and dispatchers strictly via externalized configuration (cities.json) with zero core business logic changes.

## 3. Architectural Clarification Questions & Team Assumptions (ASM-01..ASM-10)

Before deriving drivers and ADRs, the team formulated 10 architect-level clarification questions (Step 2) and documented our binding assumptions:

| ID | Clarification Question | Team Decision / Architectural Assumption | Impacted Drivers & ADRs |
|---|---|---|---|
| ASM-01 | Does GoFood replace FoodieGo v1 from scratch or extend it? | Extend FoodieGo v1 (FoodieGo.docx SAD v1.0). All existing v1 containers (Web SPA :80, API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005, PostgreSQL 15, RabbitMQ 3, Redis 7) remain canonical; v2 repairs Appendix A risks R1–R10 and adds GoFood mobility/chat containers. | BG-05, ADR-001 |
| ASM-02 | How many active drivers, restaurants, and peak bursts must Da Nang support at pilot launch? | 3,000 concurrent active drivers, 1,500 partner restaurants, peak windows 11:00–13:00 and 17:00–20:00, burst ceiling 800 orders in 5 minutes (~2.67 orders/s average, ~8–10 orders/s sub-minute spike). Note: FoodieGo v1's assumption of 5,000 orders/day (FoodieGo.docx Table 16) is upgraded to reflect combined food + ride-hailing demand. | QA-01, QA-06 |
| ASM-03 | What is the exact driver GPS reporting cadence and payload budget? | Each active driver emits 1 GPS ping every 3 seconds (1,000 msg/s at 3,000 drivers). Compact JSON payload is ~200 bytes (driverId, cityId, lat, lng, heading, speed, ts, seq). | QA-06, ADR-007, ADR-009 |
| ASM-04 | Do we need to store all raw 3-second GPS pings permanently? | No. Hot location queries read only the latest position in Redis GEO (< 1 MB RAM for 3,000 drivers). Cold historical storage records downsampled trip breadcrumbs (1 point / 15–30s) only while an order/ride is active (ASSIGNED/PICKED_UP), purged after 30 days per Vietnam Decree 13/2023/ND-CP. | Legal, ADR-007 |
| ASM-05 | How long should a driver stay offline before an active order is considered compromised? | Transient cellular dropouts up to 45 seconds must be tolerated silently. We set DRIVER_OFFLINE_GRACE_MS = 120000 (120 seconds)—more than 2.6x the 45s drop—before flagging an active delivery/ride to Ops/Dispatch, while SEARCHING_DRIVER expands radius 2 km → 5 km → 8 km across a 120s search window. | QA-02, State Machine |
| ASM-06 | When does dynamic surge pricing activate? | Surge pricing is computed per city/grid cell on a sliding window. When local demand/supply ratio > 1.5, the surge multiplier rises > 1.0 (capped safely, e.g., 1.0x to 2.5x) and emits SurgeUpdated on the Mobility Plane. | QA-01, UC-08, ADR-003 |
| ASM-07 | What real-world payment, mapping, and SMS gateways are used in this course project? | Per FoodieGo.docx Section 1.2 & Table 8 (BC-05), no commercial contracts exist. Online payments use the simulated IPaymentGateway adapter (Mock PSP with HMAC-SHA256 signed webhooks); maps use open-source Leaflet + OpenStreetMap tiles (with local Canvas fallback when offline); SMS/push notifications are stubbed/logged. | BC-05, QA-07 |
| ASM-08 | How is Hue (hue) different from Da Nang (danang) when expanding? | Hue uses distinct geographic bounding boxes, grid partitioning keys (geo:drivers:hue), local base fares/surge caps, and city-scoped dispatcher consumer bindings configured declaratively in cities.json—with zero core code changes and zero cross-city matching leaks. | QA-04, ADR-006 |
| ASM-09 | What are the consistency semantics if the message broker or WebSocket backplane lags? | GPS stream (LocationUpdated) accepts dropping stale/superseded coordinates (latest-wins coalescing) to protect p95 display latency (<= 2,000 ms). Order/ride state events (OrderCreated, DriverAssigned, PaymentAuthorized, etc.) require at-least-once delivery + idempotent consumers and transactional outbox—never dropped. | QA-02, QA-03, QA-06, ADR-008, ADR-009 |
| ASM-10 | How do we execute genuine M4 QA measurements without Docker installed on the local Windows evaluation host? | The prototype implements a Dual-Mode Architecture: Docker Compose Mode (docker-compose.yml using redis:7-alpine :6379) and Native Multi-Process Mode (Windows Node.js v24 spawning broker-geo-store :4000, location-service :4001, dispatcher-1 :4002, dispatcher-2 :4003, realtime-gateway :4004, and driver-simulator as separate OS processes communicating over TCP/HTTP/WS). All M4 measurements are genuine runtime measurements on the documented Windows host, never estimated. | TC-06, M4 Verification |

## 4. Repository Structure

The project repository at gofood-se403/ mirrors the SE 403 milestone layout and extends FoodieGo v1's monorepo convention (FoodieGo.docx Section 9.1):

| gofood-se403/ ├──	README.md	# Project overview, dual-mode setup, and QA verification guide ├──	ai-log.md	# Mandatory 3-member AI usage log (Kept / Modified / Rejected & Why) ├──	.gitignore ├──	docs/ │	├──	00-kickoff-team-assumptions.md # Stage 0: Team roles, 5-sentence summary, ASM-01..ASM-10 │	├──	01-architectural-drivers.md # M1: BG-01..05, 7 Stakeholders, UC-01..10, Constraints, Load Math, QA-01..08, Utility Tree │	├──	02-architecture-design-v1.md # M2: Tactics, Style Comparison, Event/Geo/WS Comparisons, State Machine, View Narratives │	├──	03-atam-evaluation-and-v2.md # M3: Shortened ATAM, S1..S6, T1..T4, RK-01..06, NR-01..04, FoodieGo R1-R10 Fixes, Peer Review, v2 Delta │	├──	04-prototype-and-qa-verification.md # M4: Code-to-C4 mapping, dual-mode runbook, genuine measured QA results │	├──	05-lessons-defense-checklist.md # M5: Lessons learned, oral defense Q&A prep, pre-submission checklist │	├──	06-m5-presentation-outline.md # M5: 16:9 slide deck storyboard & speaker script │	└──	verification/	# M4 genuine JSON telemetry & rendered matplotlib/Pillow charts ├──	adr/ │	├──	ADR-001.md	# Hybrid Event-Driven Microservices (Accepted) │	├──	ADR-002.md	# Dual-Plane Message Broker (Superseded by ADR-009) │	├──	ADR-003.md	# Geospatial Indexing — Redis GEO + City/Grid Partitioning (Accepted) │	├──	ADR-004.md	# Real-Time Client Channel — WebSocket + Redis Pub/Sub Backplane (Accepted) │	├──	ADR-005.md	# Anti-Double-Assignment — Basic Redis SET NX Lock (Superseded by ADR-008) │	├──	ADR-006.md	# Multi-City Config-Driven Partitioning danang -> hue (Accepted) │	├──	ADR-007.md	# Ephemeral Hot GPS + Sampled Cold Trip Breadcrumb Retention (Accepted) │	├──	ADR-008.md	# Fencing-Token Distributed Lock + Lease Heartbeat & Reclaim Sweeper (Accepted) │	└──	ADR-009.md	# Adaptive GPS Backpressure & Latest-Wins Coalescing with Isolated Planes (Accepted) ├──	diagrams/	# 8 Mermaid (.mmd) sources + 8 rendered high-DPI PNGs with legends ├──	src/	# Dual-mode Node.js v24 ES-module prototype + docker-compose.yml + tests └──	scripts/	# Diagram renderer, DOCX report builder, PPTX deck builder |
|---|

# Section 1. Milestone 1: Architectural Drivers, Load Math & Utility Tree

## 1. Measurable Business Goals (BG-01..BG-05)

| ID | Business Goal | Measurable Success Target | Linked QA Scenarios |
|---|---|---|---|
| BG-01 | Launch a unified Da Nang food delivery and motorbike ride-hailing platform extending FoodieGo v1.0. | Support 3,000 concurrent active drivers and 1,500 partner restaurants in Da Nang (danang) with live map tracking (p95 <= 2,000 ms). | QA-06 |
| BG-02 | Capture lunch (11:00–13:00) and dinner (17:00–20:00) rush-hour demand without platform outages. | Process 800 orders in 5 minutes at peak with p95 driver matching ≤ 10s, error rate < 1%, and >= 99.9% ordering availability even if chat/reviews fail. | QA-01, QA-05 |
| BG-03 | Guarantee trustworthy order fulfillment and zero conflicting driver dispatches. | 0 double-assigned orders, 0 lost orders during transient 45s driver cellular drops, and <= 10s failover recovery if a dispatcher replica crashes. | QA-02, QA-03, QA-08 |
| BG-04 | Expand rapidly across Central Vietnam starting with Hue (hue) without engineering rewrites. | Onboard a new city via declarative cities.json configuration and container deployment in <= 1 engineering day with 0 core code changes and 0 cross-city leaks. | QA-04 |
| BG-05 | Protect customer/driver personal data and prevent financial/role abuse while resolving FoodieGo v1 R1–R10. | 100% rejection (401/403) of forged webhooks or unauthorized state transitions; compliance with Vietnam Decree 13/2023/ND-CP via bounded GPS retention and PII controls. | QA-07, ADR-007 |

## 2. Stakeholders & Stakeholder Conflict Matrix

### 2.1 The 7 GoFood Stakeholders

| # | Stakeholder | Role & Interaction with GoFood | Primary Concerns | Top Quality Attributes |
|---|---|---|---|---|
| 1 | Customer | Orders food or motorbike rides; tracks driver live on map; pays via cash/e-wallet; chats & rates. | Fast driver matching, accurate live map ETA, fair pricing during rain/peak, personal location privacy, ordering works even if chat breaks. | Performance (QA-01, QA-06), Availability (QA-05), Privacy |
| 2 | Driver | Accepts food deliveries or rides; streams GPS every 3s; updates trip states through unstable 4G zones. | No accidental order cancellation during brief tunnel/signal drops; never arriving at a restaurant only to find another driver already took the order; timely wallet payouts. | Reliability (QA-02, QA-03), Availability |
| 3 | Merchant / Restaurant | Manages menus (1,500 restaurants in Da Nang), accepts orders, marks READY_FOR_PICKUP. | Order state stays synchronized with food preparation; no stale/ghost orders piling up at pickup counters during lunch rush. | Consistency (QA-03), Performance (QA-01) |
| 4 | Dispatch Team | Monitors peak supply/demand imbalance, surge multipliers, and stuck/unmatched orders across cities. | Rapid matching (<= 10s), dynamic surge activation when demand/supply > 1.5, clean visibility of city partitions (danang vs hue). | Performance (QA-01), Scalability (QA-04), Fault Tolerance (QA-08) |
| 5 | Customer Support (CSKH) | Resolves complaints, lost deliveries, delayed refunds, and driver-customer disputes. | Complete immutable order_status_history timeline and sampled trip breadcrumbs to audit disputes without guessing. | Auditability, Reliability (QA-02), Traceability |
| 6 | Accounting / Finance | Reconciles cash/e-wallet collections, driver wallets, merchant payouts, and refunds at end of day. | Zero forged payment webhooks, exact idempotent payment/refund ledgers, zero double payouts for double-assigned trips. | Security (QA-07), Consistency (QA-03) |
| 7 | Operations / DevOps Team | Runs containers, monitors Prometheus/Loki/Tempo (FoodieGo.docx Sec. 11.3), controls cloud/storage cost, deploys new cities. | Bounded Redis/PostgreSQL storage growth, zero-downtime dispatcher recovery (<= 10s), easy city onboarding via config (<= 1 day), fault isolation. | Modifiability (QA-04), Fault Tolerance (QA-08), Cost-Efficiency |

### 2.2 Stakeholder Conflict Matrix

| Conflicting Pair | Nature of Architectural Conflict | Architectural Resolution |
|---|---|---|
| Customer & Dispatch vs. Operations / Finance (Storage Cost) | Customers and Dispatch want high-frequency live map updates (<= 2s latency, 3s GPS pings), whereas Operations/Finance reject storing 17.28 GB/day of raw GPS telemetry in PostgreSQL. | Separate hot in-memory Redis GEO (< 1 MB) for live tracking from downsampled active-trip breadcrumbs (15–30s) in cold storage (ADR-007). |
| Driver vs. Customer & Dispatch (Offline Timeout) | Drivers need long offline grace periods so brief 45s cellular dead zones do not cancel active trips; Customers/Dispatch want quick reassignment if a driver abandons a trip. | Asymmetric timeouts by state: short 120s expanding search in SEARCHING_DRIVER, generous 120,000 ms (DRIVER_OFFLINE_GRACE_MS) in PICKED_UP with buffered reconnect sync (QA-02). |
| Customer (Privacy / Decree 13) vs. Customer Support & Accounting (Audit) | Decree 13/2023/ND-CP mandates data minimization and deletion rights for location/PII, whereas CSKH and Accounting require historical trip and payment evidence for disputes and tax reconciliation. | Decouple PII/GPS breadcrumbs (30-day TTL purge) from immutable financial/state-transition ledgers (order_status_history, payments) that reference opaque UUIDs. |
| Driver (Earnings) vs. Customer (Fair Price) | Drivers demand higher surge multipliers during lunch/rain peaks to accept distant pickups; Customers churn if surge spikes abruptly or feels opaque. | Deterministic zone-based surge formula triggered strictly when demand/supply > 1.5 (QA-01), broadcast transparently via SurgeUpdated before checkout confirmation. |

## 3. Use-Case View (UC-01..UC-10) & Critical Exceptions

GoFood inherits UC-01–UC-05 from FoodieGo.docx Section 4 (Table 9) and adds UC-06–UC-10 for real-time mobility, surge pricing, chat/reviews, and failure recovery:

| ID | Use Case | Primary Actors | Brief Flow Summary | Critical Exception Flows (AI-Audited) |
|---|---|---|---|---|
| UC-01 | Place Food Order (Checkout) (FoodieGo v1 ext.) | Customer, Merchant, System | Customer submits cart with Idempotency-Key; Order Service snapshots menu prices from Restaurant Service, calculates surge/delivery fee, commits order + OrderPendingReservation via outbox. | E1.1: Duplicate Idempotency-Key returns cached 201 result (0 duplicate orders). E1.2: Stock reservation fails (ReservationFailed) → state moves to CANCELLED/FAILED cleanly (fixes FoodieGo R2), customer notified immediately. |
| UC-02 | Pay & End-of-Day Wallet Reconciliation (FoodieGo v1 ext.) | Customer, Payment PSP, Driver, Accounting | Upon InventoryReserved, PaymentRequested triggers cash or e-wallet (IPaymentGateway); HMAC-SHA256 webhook updates payments & emits PaymentAuthorized; daily batch reconciles driver wallet ledger. | E2.1: Forged HMAC signature or timestamp > 300s → rejected 403, logged to security metrics (QA-07). E2.2: Payment fails after reservation → emits ReleaseInventoryCommand (fixes FoodieGo R5). |
| UC-03 | Merchant Accepts & Prepares Order (FoodieGo v1) | Merchant | Merchant accepts the order. Once stock and payment are also confirmed, the order moves CREATED → SEARCHING_DRIVER and the driver search starts. The customer can cancel only before this acceptance. | E3.1: Merchant rejects, or the order is still CREATED after 30 minutes → compensation triggers ReleaseInventoryCommand + RefundPaymentCommand. |
| UC-04 | Driver Accepts, Picks Up & Delivers (FoodieGo v1 ext.) | Driver, Customer | Matched driver accepts (ASSIGNED), collects food or passenger (PICKED_UP), completes trip (DELIVERED), recording every hop in order_status_history. | E4.1: Unauthorized role (e.g., Customer calling PICKED_UP) → rejected 403 (QA-07). E4.2: Delivery update error is propagated and retried rather than swallowed (fixes FoodieGo R9). |
| UC-05 | Admin Approves Driver/Merchant & Configures City (FoodieGo v1 ext.) | Operations/Admin | Admin approves PENDING merchant/driver accounts in Identity Service and registers/updates city partition metadata in cities.json (danang, hue). | E5.1: Unapproved driver tries to stream GPS or accept dispatch → rejected 401/403. E5.2: Invalid city polygon/config fails schema validation before deployment (QA-04). |
| UC-06 | Request Motorbike Ride (GoFood v2) | Customer, Driver | Customer enters pickup/dropoff coordinates in active city; system estimates distance/fare + surge, transitions CREATED -> SEARCHING_DRIVER, and dispatches nearest driver. | E6.1: Pickup & dropoff span incompatible cities → rejected 400 with zero cross-city dispatch (QA-04). E6.2: Zero drivers accept within 120s (2 -> 5 -> 8 km) → transitions to FAILED (UC-10). |
| UC-07 | Stream Driver GPS & Live Map Tracking (GoFood v2) | Driver, Customer, Dispatch | Driver app pushes GPS ping every 3s to location-service; location-service updates Redis GEO & emits LocationUpdated; realtime-gateway pushes to subscribed Leaflet maps via WebSocket. | E7.1: Broker/network lag causes queue buildup → location-service applies latest-wins coalescing per driverId, dropping stale intermediate coordinates (ADR-009). |
| UC-08 | Dynamic Surge Pricing Calculation (GoFood v2) | Dispatch, System | Every window tick, dispatch-matching-service compares active order demand vs. idle drivers per city zone; when demand/supply > 1.5, publishes SurgeUpdated. | E8.1: Geo-store temporarily unreachable → falls back to last-known bounded surge multiplier (1.0x) with stale flag rather than blocking order placement. |
| UC-09 | In-Trip Chat & Post-Trip Review (GoFood v2) | Customer, Driver, Merchant | Customer & driver exchange messages via chat-review-service (:3006) during ASSIGNED/PICKED_UP; customer submits rating after DELIVERED. | E9.1: chat-review-service crashes or times out → API Gateway circuit breaker isolates :3006; Order Service & matching remain >= 99.9% available (QA-05). |
| UC-10 | Driver Disconnect, Re-Dispatch & Failover (GoFood v2) | Driver, System, Dispatch | Handles 45s driver signal drop during PICKED_UP (buffered client sync on reconnect) and dispatcher instance crash mid-burst (lease expiration + sweeper reclaim). | E10.1: Driver offline <= 120s → trip preserved; buffered GPS/status syncs within <= 5s (QA-02). E10.2: dispatcher-1 killed → dispatcher-2 reclaims lease in <= 10s with fencingToken++, 0 double-assigns (QA-03, QA-08). |

## 4. Technical, Business & Legal Constraints

### 4.1 Constraint vs. Requirement Distinction

| Self-Check Question: How does a Constraint differ from a Requirement? Give a concrete example from GoFood. •	A Requirement (functional or quality attribute) specifies what the system must do or how well it must behave and is subject to architectural trade-offs and design choices (e.g., QA-01: "Match drivers within p95 ≤ 10s during an 800-order/5-min lunch peak" — we choose Redis GEO + competing dispatchers to achieve it). •	A Constraint is a fixed, non-negotiable boundary imposed by technology baseline, budget, schedule, or law that restricts design freedom before architecture begins (e.g., Legal: "Vietnam Decree 13/2023/ND-CP mandates personal data minimization and retention limits", or BC-04: "Zero software licensing budget; 100% open-source stack extending FoodieGo v1"). |
|---|

### 4.2 Constraint Inventory

| Category | ID | Constraint | Architectural Impact on GoFood v2 |
|---|---|---|---|
| Technical | TC-01 | Extend FoodieGo v1 Stack (FoodieGo.docx Table 7 TC-01–TC-04): Node.js 20+ ES modules, Express, React 19 SPA, PostgreSQL 15, Redis 7, RabbitMQ 3, pnpm monorepo conventions. | Reuse core services (:3000–:3005), transactional outbox/inbox, and @foodiego/* contracts; add GoFood mobility services on :4000–:4004 and :3006. |
| Technical | TC-02 | Single-Host / Containerized Reference + Dual-Mode Prototype: Production target runs containerized services; the first evaluation host (Windows, Node.js v24.13.0, Python 3.14.5) had no local Docker daemon installed. | Provide both docker-compose.yml (redis:7-alpine :6379) and a faithful Native Multi-Process Mode (broker-geo-store :4000) so real M4 QA benchmarks execute natively. |
| Technical | TC-03 | Database & Broker Are Separate Systems: PostgreSQL 15 and RabbitMQ 3 / Redis 7 lack distributed 2PC transactions. | Transactional state mutations MUST use Outbox + Idempotent Inbox + Fencing-Token CAS (ADR-008), never naive dual-writes. |
| Business | BC-01 | Zero Licensing Budget & Course Schedule: 3-person team delivering M0–M5 within a 15-week semester with zero commercial API spend (FoodieGo.docx Table 8 BC-04, BC-05). | Strictly open-source tools (Redis, RabbitMQ, PostgreSQL, Leaflet/OSM, Node.js); simulated IPaymentGateway mock webhooks instead of live Stripe/VNPay contracts. |
| Business | BC-02 | Server Is Single Source of Truth & Authenticated (FoodieGo.docx BC-02, BC-03): No guest checkout; prices, surge multipliers, and order transitions are validated server-side. | Every HTTP/WS mutation requires a verified JWT + role guard (authorize(...)); client-supplied prices or statuses are ignored. |
| Legal | LC-01 | Vietnam Decree 13/2023/ND-CP (Personal Data Protection) (FoodieGo.docx Table 8 Legal): Protects customer/driver names, phone numbers, addresses, license data, and continuous GPS location history. | Requires explicit consent tracking, strict data minimization (never store raw 3s GPS history indefinitely), 30-day cold breadcrumb TTL purge (ADR-007), and PII separation from anonymized analytics. |

## 5. Location Load & Storage Engineering Math

Every numeric threshold in QA-06 and ADR-007 is derived directly from Topic 3's fleet parameters:

### 5.1 Ingestion Throughput & Bandwidth

•	Fleet & Cadence: 3,000 active drivers × (1 GPS update / 3 seconds) = 1,000 msg/s sustained peak ingestion.

•	Payload Size: Compact JSON telemetry message (driverId, cityId, lat, lng, heading, speed, ts, seq) ≈ 200 bytes.

•	Network Bandwidth: 1,000 msg/s × 200 B/msg = 200 KB/s (≈ 1.6 Mbps raw payload ingress; ~250–300 KB/s with TCP/HTTP or WebSocket framing).

### 5.2 Daily Storage Growth Calculations

1.	24-Hour Theoretical Full-Fleet Ceiling:

| 1,000 msg/s × 86,400 s/day = 86,400,000 messages/day 86,400,000 messages/day × 200 bytes = 17,280,000,000 bytes ≈ 17.28 GB/day (≈ 518.4 GB/month raw) |
|---|

(Note: Including PostgreSQL row headers ~24 B/row and B-tree indexes, storing all raw pings in PostgreSQL would exceed 25–30 GB/day and cause severe vacuum/WAL write amplification.)

2.	Realistic 14-Hour Operating Window (07:00–21:00, ~60% Mean Fleet Duty = 1,800 Concurrent Drivers):

| (1,800 / 3) msg/s × (14 × 3,600 s) = 600 × 50,400 = 30,240,000 messages/day 30,240,000 messages/day × 200 bytes ≈ 6.05 GB/day |
|---|

### 5.3 Storage Retention Decision (ADR-007)

•	Decision: Do NOT store raw 3-second GPS history in PostgreSQL.

•	Hot Real-Time State (Redis GEO + Driver Hash): Store only the latest coordinate per active driver (GEOADD geo:drivers:{cityId} lng lat driverId + HSET driver:meta:{driverId}). Memory footprint for 3,000 drivers: 3,000 × 128 B ≈ 384 KB (< 1 MB RAM).

•	Cold Dispute/Audit Trail (Sampled Active-Trip Breadcrumbs): Record breadcrumbs only during active trips (ASSIGNED / PICKED_UP) downsampled to 1 point per 15–30s (~10x reduction, < 60 MB/day across 5,000–10,000 trips/day) in a time-partitioned table/object store with an automated 30-day TTL purge compliant with Decree 13/2023/ND-CP.

## 6. Quality Attribute Scenarios (QA-01..QA-08)

All 8 scenarios follow Bass et al.'s 6-part specification and cover 5 distinct quality attributes (Performance, Reliability, Scalability/Modifiability, Availability, Security, plus Fault Tolerance):

| ID | Attribute & Rank | Source | Stimulus | Artifact | Environment | Response | Response Measure | Metric Origin & Verification |
|---|---|---|---|---|---|---|---|---|
| QA-01 | Performance (H,H) ASR-1 | Customers (food + ride) | Peak lunch burst of 800 orders in 5 minutes across Da Nang zones | Order Service, dispatch-matching-service, broker-geo-store / Redis GEO | 12:00 peak load with 3,000 active drivers; high local demand/supply ratio (> 1.5) | Dispatchers query Redis GEO radius (2→5→8 km), compute surge multiplier, acquire fencing lock, and assign nearest driver | Matching p95 ≤ 10s; error rate < 1%; surge > 1.0 when demand/supply > 1.5 | Topic 3 rubric (<= 10s); verified in M4 Exp 2 (800-order burst benchmark) |
| QA-02 | Reliability (H,H) ASR-2 | Driver mobile client | Driver loses cellular signal for 45 seconds while in PICKED_UP state | location-service, dispatch-matching-service, realtime-gateway | Active delivery/ride in urban dead zone; DRIVER_OFFLINE_GRACE_MS = 120000 | Server holds trip within 120s grace window; driver app buffers GPS/state deltas locally and replays ordered sequence upon reconnect | 0 lost orders; 0 premature cancellations; buffered sync completes <= 5s after reconnect | Topic 3 mandatory scenario (b) + 120s >> 45s grace rule; verified in M4 Exp 4 |
| QA-03 | Reliability (H,H) ASR-3 | Two competing dispatcher instances | dispatcher-1 and dispatcher-2 simultaneously attempt to match the same SEARCHING_DRIVER order | dispatch-matching-service (:4002, :4003), Redis Fencing Lock, Order Service | Concurrent peak matching with horizontal dispatcher replicas | Redis fencing-token lock (SET NX PX + monotonic fencingToken) grants exclusive lease to winner; conditional CAS rejects stale writer | double_assigned = 0; loser cleanly skips or receives 409 Conflict | Topic 3 mandatory scenario (c); verified in M4 Exp 3 |
| QA-04 | Scalability / Modifiability (H,H) ASR-4 | Operations / DevOps Engineer | Onboard new city Hue (hue) alongside Da Nang (danang) | cities.json config loader, location-service, dispatch-matching-service, realtime-gateway | Multi-city production deployment | System loads hue bounding box, Redis GEO partition geo:drivers:hue, and fare/surge rules from config and spins up city workers | Onboarded in <= 1 engineering day; 0 core logic edits; 0 cross-city matching leaks | Topic 3 mandatory scenario (d) + ADR-006; verified via unit/integration tests + hue city isolation check |
| QA-05 | Availability (H,M) | Infrastructure fault / Runtime crash | chat-review-service (:3006) crashes or hangs (500/timeout) during lunch peak | API Gateway (:3000), Order Service (:3003), chat-review-service (:3006) | 12:00 peak load (800 orders / 5 min) | API Gateway isolates :3006 behind independent route timeout & circuit breaker; core ordering & dispatch never call :3006 synchronously | Core ordering & dispatch remain >= 99.9% available; chat/review shows graceful degraded banner | Topic 3 rubric (99.9%, chat/review fault isolation); verified by code isolation & gateway circuit-breaker design |
| QA-06 | Performance (H,H) ASR-5 | 3,000 active drivers | Drivers continuously emit 1 GPS update / 3s (1,000 msg/s sustained) | location-service (:4001), Mobility Plane (Redis GEO + Pub/Sub), realtime-gateway (:4004) | Normal-to-peak traffic with active Leaflet map WebSocket subscribers | location-service applies latest-wins coalescing per driver, updates Redis GEO, publishes LocationUpdated to WS rooms | Ingestion throughput >= 1,000 msg/s; E2E WS map display latency p95 ≤ 2,000 ms | Topic 3 rubric (3,000 / 3s = 1,000 msg/s, <= 2s map); verified in M4 Exp 1 |
| QA-07 | Security (H,M) | External attacker or malicious client | Attacker posts forged/replayed PSP webhook or customer attempts driver/merchant-only state transition (PICKED_UP) | Payment Service (:3005), API Gateway (:3000), OrderStateMachine | Internet-facing endpoints under untrusted traffic | HMAC-SHA256 + timingSafeEqual + 300s replay check rejects forged webhooks; JWT + RBAC actor-guard middleware rejects unauthorized transitions | 100% rejected (401/403); 0 unauthorized state or payment mutations | FoodieGo.docx Sec. 3.1 QA-02 & Sec. 11.1–11.2; verified by unit security guard tests |
| QA-08 | Fault Tolerance (M,H) (verified with ASR-3) | Runtime process failure | Hard-kill (SIGKILL / docker stop) dispatcher-1 (:4002) mid-800-order burst while holding active leases | dispatch-matching-service (dispatcher-1, dispatcher-2), Lease Reclaim Sweeper | Peak burst with 2 active dispatcher replicas | dispatcher-2 (:4003) detects expired heartbeat/lease via Reclaim Sweeper, increments fencingToken, and re-queues/completes orphaned orders | Surviving dispatcher reclaims <= 10s; 0 lost orders; 0 double-assignments | Topic 3 prototype requirement (docker stop dispatcher); verified in M4 Exp 3 |

## 7. Utility Tree & ASR Prioritization

### 7.1 Quality Attribute Utility Tree

Figure 1: GoFood v2 Utility Tree mapping Performance, Reliability, Scalability/Modifiability, Fault Tolerance, Availability, and Security scenarios (QA-01..QA-08).

| GoFood v2 Utility ├──	Performance │	├──	Peak order matching <= 10s p95 @ 800 orders/5min; surge > 1.0 when d/s > 1.5	──> QA-01 (H,H) [ASR-1] │	└──	1,000 GPS msg/s ingestion; E2E WebSocket map latency <= 2,000 ms p95	──> QA-06 (H,H) [ASR-5] ├──	Reliability │	├──	Survive 45s driver signal drop in PICKED_UP (0 lost, <= 5s reconnect sync)	──> QA-02 (H,H) [ASR-2] │	└──	Zero double-assignments under concurrent dispatcher lock races	──> QA-03 (H,H) [ASR-3] ├──	Scalability / Modifiability │	└──	Onboard Hue via cities.json in <= 1 day, 0 core edits, 0 cross-city leaks	──> QA-04 (H,H) [ASR-4] ├──	Fault Tolerance │	└──	Hard-kill 1 of 2 dispatchers mid-burst -> reclaim <= 10s, 0 lost/dups	──> QA-08 (M,H) [Verified w/ ASR-3] ├──	Availability │	└──	chat-review-service failure does not degrade ordering (< 0.1% impact)	──> QA-05 (H,M) └──	Security 	└──	Forged webhook or invalid actor state transition -> 100% rejected (401/403)	──> QA-07 (H,M) |
|---|

### 7.2 Justification of (H,H) vs. (H,M) & (M,H) Rankings

| Self-Check Question: Why are QA-01, QA-02, QA-03, QA-04, and QA-06 ranked (H,H) while QA-05 and QA-07 are ranked (H,M)? •	Why (H,H) for the 5 ASRs (ASR-1..ASR-5): Each combines High Business Importance (directly governs core revenue, driver/customer trust, or Central Vietnam expansion) with High Technical Risk (cannot be solved by FoodieGo v1's existing REST + RabbitMQ + polling architecture—requires new geospatial indexing, real-time WS pub/sub backplanes, distributed fencing locks, offline state reconciliation, and city partition isolation). •	Why (H,M) for QA-05 (Availability) and QA-07 (Security): Both are High Business Importance (ordering outage or forged payment costs immediate revenue/trust), but Medium Technical Risk because proven patterns already exist in our FoodieGo v1 baseline (FoodieGo.docx Section 5.1 & 11.1–11.2: asynchronous saga isolation, HMAC-SHA256 webhook verification with 300s replay check, and JWT + RBAC middleware). Applying them to :3006 and the GoFood state machine requires disciplined wiring rather than novel distributed systems engineering. •	Why (M,H) for QA-08 (Fault Tolerance): Process crash mid-burst is less frequent than normal peak load (Medium probability/business frequency) yet carries High Technical Risk (split-brain lease recovery). Because it directly tests the same lease/fencing mechanism as ASR-3 (QA-03), it is promoted into M4 verification alongside the 5 (H,H) ASRs. |
|---|

# Section 2. Milestone 2: Architecture Design v1, Tactics, Comparisons & Views

## 1. Architectural Tactics per ASR (Bass et al.)

For every Architecturally Significant Requirement (ASR-1..ASR-5) plus QA-05 and QA-07, we evaluated 2–3 tactics from Bass, Clements, and Kazman (Software Architecture in Practice), documented our selection rationale, and explicitly recorded which other quality attribute is negatively impacted by each chosen tactic (Step 7 self-check).

| ASR / QA | Candidate Tactics (Bass et al.) | Chosen Tactic(s) & Architectural Realization | Rationale | Negative Impact on Other QAs (Trade-off) |
|---|---|---|---|---|
| QA-01 (H,H) ASR-1 Performance | 1. Maintain Multiple Copies of Data (Redis GEO cache) 2. Introduce Concurrency (parallel dispatchers) 3. Bound Queue Sizes / Increase Computation Efficiency (pre-filtered city radius) | Maintain Multiple Copies (Redis GEO) + Introduce Concurrency (dispatcher-1, dispatcher-2) | Querying PostgreSQL with Haversine over 3,000 drivers during an 800-order/5-min burst fails <= 10s. In-memory Redis GEOSEARCH + parallel dispatchers deliver sub-100ms candidate lookup. | Consistency & Complexity: Introduces replica race conditions (QA-03) and potential stale coordinates between 3s pings. |
| QA-02 (H,H) ASR-2 Reliability | 1. State Resynchronization (buffered client sync) 2. Increase Timeout Margin / Predictive Grace Window 3. Rollback / Compensate immediately | State Resynchronization + Asymmetric Grace Window (DRIVER_OFFLINE_GRACE_MS = 120000 >> 45s) | Immediate rollback on a 45s cellular drop cancels valid PICKED_UP deliveries. Buffering client deltas with ordered sequence replay preserves trip integrity. | Staleness / Re-dispatch Delay: A truly abandoned trip takes up to 120s before Ops/Dispatch escalates or re-assigns. |
| QA-03 (H,H) & QA-08 (M,H) ASR-3 Reliability / Fault Tolerance | 1. Pessimistic DB Row Lock (SELECT FOR UPDATE) 2. Heartbeat + Active Redundancy + Fencing-Token Lease (v2 ADR-008) 3. Leader-Only Single Dispatcher | v1: Basic Distributed Lock (SET NX, ADR-005) v2 (ATAM Fix): Fencing-Token Lease + Heartbeat + Reclaim Sweeper (ADR-008) + Conditional CAS | Single leader fails QA-08 (crash downtime); DB row lock couples hot matching to FoodieGo's shared PostgreSQL pool. Redis fencing token + DB/state CAS prevents split-brain while enabling <= 10s failover. | Latency & Code Complexity: Lease heartbeat checks and fencing-token validation add minor lock RTT (~1–3 ms) and extra sweeper logic. |
| QA-04 (H,H) ASR-4 Scalability / Modifiability | 1. Abstract Common Services / Parameterize (cities.json) 2. Split Module / Restrict Dependencies 3. Duplicate Codebase per City Fork | Parameterize (cities.json External Config) + Data Partitioning by cityId (ADR-006) | Forking code for hue creates drift across bug fixes. Declarative cities.json (bounds, grid size, surge params, Redis key prefix geo:drivers:{cityId}) enables <= 1 day onboarding. | Validation Overhead & Blast Radius: A malformed cities.json edit could disable a city or misconfigure bounds unless gated by strict startup JSON schema validation. |
| QA-06 (H,H) ASR-5 Performance | 1. Coalesce / Drop Stale Events (latest-wins) 2. Increase Resources (Vertical Scaling) 3. Batch & Asynchronous Pub/Sub Fan-out | Latest-Wins Coalescing (ADR-009) + Pub/Sub Fan-out (realtime-gateway) | At 1,000 msg/s, queueing every transient coordinate creates head-of-line lag under jitter. Coalescing per driverId keeps map latency p95 <= 2,000 ms with constant memory. | Data Loss (Intentional): Intermediate GPS points dropped during bursts are never shown on the live map or archived (acceptable for transient position, mitigated by ADR-007). |
| QA-05 (H,M) Availability | 1. Degradation / Bulkhead Isolation 2. Circuit Breaker & Timeout at Gateway 3. Active-Active Chat Replication | Bulkhead Service Isolation (:3006) + Gateway Circuit Breaker | chat-review-service is non-critical to checkout/dispatch. Isolating it on port :3006 with fail-fast gateway timeouts ensures >= 99.9% ordering availability. | UX Degradation: During :3006 outages, customer–driver in-app chat falls back to masked phone/support notice until recovery. |
| QA-07 (H,M) Security | 1. Authenticate Actors + Authorize Role (RBAC) 2. Validate Input + HMAC-SHA256 Signatures 3. Maintain Audit Trail (order_status_history) | HMAC-SHA256 (timingSafeEqual + 300s window) + JWT Actor-Guard State Machine | Closes FoodieGo R8 and enforces OrderStateMachine transitions strictly by role (customer, merchant, driver, admin). | Latency & Key Management: Adds cryptographic verification overhead on every webhook/request and requires secret rotation coordination. |

## 2. Overall Architectural Style Selection & Realism Check

### 2.1 Three-Way Architectural Style Comparison

| Evaluation Criterion / ASR | Option A: Extended Modular Monolith | Option B: Pure Choreography Microservices (Full Rewrite + Kafka) | Option C: Hybrid Event-Driven Microservices (Chosen — Extending FoodieGo v1) |
|---|---|---|---|
| QA-01 (800 orders / 5m, <= 10s) | Weak — single runtime event loop shares CPU between checkout, menus, GPS ingestion, and matching. | Strong — independent scaling, but Kafka + Zookeeper/KRaft + Schema Registry overhead slows small pilot. | Strong — FoodieGo v1 handles transactional checkout/inventory/payment; dedicated dispatch-matching-service replicas scale horizontally. |
| QA-03 / QA-08 (Failover <= 10s, 0 dups) | Poor — single-process restart drops all active matching; scaling requires full-app locks. | Strong — partitioned consumer groups, though rebalance pauses can exceed 10s unless tuned carefully. | Strong — Two stateless dispatch-matching-service replicas (:4002, :4003) coordinated via Redis fencing-token leases (<= 10s reclaim). |
| QA-04 (hue in <= 1 day) | Moderate — config possible, but monolithic deployment couples city rollouts. | Strong — independent deployables, high operational setup cost per city. | Strong — City-partitioned Redis keys + cities.json config deploys hue without touching FoodieGo v1 core services. |
| QA-05 (Chat failure isolation >= 99.9%) | Weak — memory leak or crash in chat/review crashes the entire monolith process. | Strong — full process isolation. | Strong — chat-review-service (:3006) is isolated from :3003 and :4002–:4004. |
| QA-06 (1,000 GPS/s, <= 2s WS map) | Weak — high-frequency WS/GPS churn starves transactional HTTP threads. | Strong — Kafka + separate stream consumers. | Strong — Dedicated Mobility Plane (location-service :4001 → Redis GEO/PubSub → realtime-gateway :4004). |
| 3-Person / 15-Week Delivery Realism | High initially, fails ASRs under load. | Unrealistic — rewriting 10+ services + managing Kafka cluster invites "distributed monolith" failure. | Optimal — reuses 6 proven FoodieGo v1 containers (:3000–:3005) and adds 4 focused GoFood v2 containers (:4001–:4004, :3006). |

### 2.2 Team Size & Schedule Realism + Devil's Advocate Rebuttal

| Self-Check Question: With a small team (3 members covering 5 roles) and a 15-week semester, is Hybrid Event-Driven Microservices realistic? Yes — specifically because we extend FoodieGo v1 rather than rewriting everything from scratch. Our team already owns the FoodieGo v1 baseline (FoodieGo.docx: API Gateway, Identity, Restaurant, Order, Inventory, Payment, PostgreSQL, RabbitMQ, Redis). Instead of inventing 10+ new microservices (explicitly flagged as a common SE 403 mistake), GoFood v2 preserves the existing transactional core (fixing R1–R10) and introduces only the mobility-critical services (location-service, dispatch-matching-service, realtime-gateway) plus an isolated chat-review-service. |
|---|

Devil's Advocate Challenge & Team Rebuttal:

•	Devil's Advocate Critique: "Running both RabbitMQ 3 (Transactional Plane) and Redis Streams/PubSub (Mobility Plane) adds operational complexity for a 3-person team. Why not route all GPS pings through RabbitMQ, which FoodieGo v1 already runs?"

•	Team Rebuttal: Routing 1,000 msg/s (86.4M msg/day) of ephemeral GPS pings through disk-backed durable RabbitMQ queues (FoodieGo.docx Sec. 8.2 rabbitmq-data volume) alongside financial PaymentAuthorized and OrderPendingReservation events creates head-of-line queueing risk and broker disk I/O saturation. If GPS bursts delay RabbitMQ acknowledgements, checkout sagas stall. Conversely, Redis 7 is already in FoodieGo v1's stack (FoodieGo.docx Table 7 TC-04); using Redis GEO + Pub/Sub/Streams for volatile mobility telemetry requires zero new infrastructure products while physically isolating high-churn GPS bursts from ACID order sagas (ADR-002, superseded & hardened in ADR-009).

## 3. Core Technical Comparisons

### 3.1 Event-Driven Broker Comparison by Event Class (ADR-002 / ADR-009)

| Dimension | Apache Kafka | RabbitMQ 3 (FoodieGo v1 Baseline) | Redis Streams / PubSub (Redis 7 Baseline) |
|---|---|---|---|
| Throughput & Latency | Very high (> 100k msg/s), disk sequential append (~5–20 ms) | Moderate (10k–30k msg/s), per-message acks & routing | Ultra-low latency (< 2 ms in-memory), easily sustains 1,000+ msg/s |
| Delivery Semantics & DLQ | At-least-once via offsets; replayable log; no native per-msg DLQ | At-least-once with native TTL retry queues, dead_letter_events, and replay CLI (FoodieGo.docx Sec. 6.3) | Pub/Sub is fire-and-forget; Streams offer consumer groups + acks |
| Operational Footprint | Heavy (JVM, KRaft/ZK, extra cluster beyond FoodieGo stack) | Already deployed in FoodieGo.docx | Already deployed in FoodieGo.docx |
| GoFood Plane Assignment | Rejected for 3-person pilot (over-engineered ops) | Transactional Plane: OrderCreated, RideRequested, DriverAssigned, OrderPendingReservation, InventoryReserved, ReservationFailed, InventoryReleased, PaymentRequested, PaymentAuthorized, PaymentFailed, OrderCancelled, ReleaseInventoryCommand, RefundPaymentCommand | Mobility Plane: LocationUpdated, DriverMatched, OrderStatusChanged, SurgeUpdated |

Delivery Semantics Rule:

•	Transactional Plane (RabbitMQ): At-least-once delivery + Transactional Outbox + Idempotent Inbox (inbox_events) (FoodieGo.docx Fig. 12). Duplicate deliveries are safely ignored via (event_id, consumer_name).

•	Mobility Plane (Redis Streams/PubSub): LocationUpdated uses latest-wins coalescing (stale coordinates may be dropped under backpressure); DriverMatched and OrderStatusChanged carry monotonic seq numbers so WebSocket clients reconcile missed updates cleanly on reconnect.

### 3.2 Geospatial Indexing Comparison (ADR-003)

| Criterion | Redis GEO (GEOADD / GEOSEARCH) + City Partition (Chosen) | PostGIS (ST_DWithin / GiST Index) | Custom Geohash / Uber H3 Grid in App Memory |
|---|---|---|---|
| Write Throughput (1,000 updates/s) | Sub-millisecond O(log N) in RAM (< 1 MB for 3,000 drivers) | Heavy B-tree/GiST index churn & MVCC dead tuples in shared PostgreSQL (FoodieGo.docx Sec. 10) | Fast in-process, but cannot be shared across dispatcher-1 and dispatcher-2 without sync protocol |
| Radius Query (2 -> 5 -> 8 km) | Built-in GEOSEARCH ... BYRADIUS (< 2 ms for 3,000 members) | Accurate polygon queries, higher query latency under shared DB contention | Requires custom k-ring boundary edge handling across hexagons |
| Multi-City Partitioning (danang → hue) | Native key namespacing: geo:drivers:danang, geo:drivers:hue | Requires table partitioning or WHERE city_id = ? discipline | Requires distributed state replication across replicas |
| Verdict | Accepted (ADR-003) — Zero new DB product, shared state across dispatchers, sub-ms reads/writes | Rejected for hot GPS (used only if static polygon fences needed later) | Used only logically for surge zone grid keys (cityId:gridX:gridY) on top of Redis |

### 3.3 Real-Time Client Channel Comparison (ADR-004)

| Criterion | HTTP Short/Long Polling (FoodieGo v1 Baseline) | Server-Sent Events (SSE) | WebSocket + Redis Pub/Sub Backplane (Chosen) |
|---|---|---|---|
| Directionality | Client → Server only; high header overhead per request | Server → Client push only; driver still needs separate HTTP POST for 3s GPS | Full-duplex (WS /ws): pushes live map updates to customers AND streams telemetry/acks cleanly (with HTTP POST /location fallback) |
| E2E Map Latency (QA-06) | Poor (1–5s poll interval waste or gateway saturation) | Good (< 500 ms server push) | Excellent (< 50 ms local, p95 <= 2,000 ms E2E) |
| Horizontal Scaling Across Instances | Stateless | Requires sticky sessions or Redis Pub/Sub | Redis Pub/Sub Backplane broadcasts room updates (city:danang, order:{id}) across multiple realtime-gateway nodes without sticky-session SPOF |
| Reconnect Strategy | Implicit next poll | Browser auto-reconnects with Last-Event-ID | Client reconnects with exponential backoff + jitter and sends sinceSeq to replay missed OrderStatusChanged events while receiving fresh driver coordinates |

## 4. Order & Ride State Machine (CREATED → ... → DELIVERED / CANCELLED / FAILED)

Figure 2: Unified Order & Ride Lifecycle State Machine (CREATED → SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED / CANCELLED / FAILED) with RBAC guards and 120s offline grace.

GoFood unifies food delivery (FoodieGo.docx Sec. 5.3 & Fig. 13) and motorbike ride-hailing under a single deterministic state machine in Order Service / dispatch-matching-service, fixing FoodieGo v1 risks R1 (RESERVED undefined), R2 (PENDING -> FAILED forbidden), and R6 (InventoryReleased vs InventoryExpired). For food orders the table follows the integrated FoodieGo code (branch feat/v2-update), where the restaurant accepts before the driver search starts. The prototype has no restaurant step and starts the search right after payment. The 120s, 900s and 3,600s limits run in the prototype; FoodieGo enforces a 30-minute limit on CREATED orders:

| Current State | Trigger / Event | Next State | Allowed Actor Guard (QA-07) | Timeout / Grace Window | Side Effects & Compensations |
|---|---|---|---|---|---|
| (Initial) | POST /orders or POST /rides (Idempotency-Key) | CREATED | customer (verified JWT) | — | Price/surge snapshot; transactional outbox emits OrderPendingReservation (food) or RideRequested (ride). |
| CREATED | Restaurant accepts, with InventoryReserved + PaymentAuthorized (rides: no restaurant step) | SEARCHING_DRIVER | merchant (system for rides) | 120s max search (expanding radius 2 km → 5 km → 8 km every 40s) | Emits OrderCreated / RideRequested; dispatchers acquire fencing lock (ADR-008) and rank nearest drivers. |
| CREATED | ReservationFailed or PaymentFailed | FAILED | system (Saga) | — | Fixes FoodieGo R2; emits ReleaseInventoryCommand / RefundPaymentCommand if partial; notifies customer. |
| CREATED | Customer cancels, or restaurant rejects, before the restaurant accepts | CANCELLED | customer / merchant / admin | — | Emits OrderCancelled, ReleaseInventoryCommand, RefundPaymentCommand (R5 fixed). A customer cancel after acceptance is refused with 409. |
| SEARCHING_DRIVER | DriverMatched + DriverAssigned (fencingToken CAS valid) | ASSIGNED | system (dispatch-matching-service w/ valid lease) + driver accept | 900s (15 min) pickup arrival SLA | Stores assignedDriverId & fencingToken; emits DriverAssigned + OrderStatusChanged. |
| SEARCHING_DRIVER | 120s search exhausted (8 km max radius, 0 drivers) | FAILED | system (Timeout Sweeper) | 120s | Triggers OrderCancelled compensation (ReleaseInventoryCommand + RefundPaymentCommand) & customer prompt. |
| SEARCHING_DRIVER | Admin or system cancels (food); customer may also cancel a ride | CANCELLED | admin / system | — | Releases lock & triggers inventory/payment compensation. |
| ASSIGNED | Driver arrives & confirms food pickup / rider boarding | PICKED_UP | driver (must match assignedDriverId) | 3,600s (60 min) trip ceiling; DRIVER_OFFLINE_GRACE_MS = 120000 | Emits OrderStatusChanged; cold breadcrumb sampling active (15–30s). |
| ASSIGNED | Driver rejects/drops or 900s SLA exceeded | SEARCHING_DRIVER (or CANCELLED) | driver / system (Reclaim Sweeper) | 900s | Releases fencing lease; increments fencingToken and re-dispatches; if retries exhausted → CANCELLED + refund. |
| PICKED_UP | Driver offline <= 120s (e.g., 45s cellular drop, QA-02) | PICKED_UP (Preserved) | system (Grace Monitor) | DRIVER_OFFLINE_GRACE_MS = 120000 | Trip stays intact; driver client buffers telemetry/transition locally and replays <= 5s on reconnect. |
| PICKED_UP | Driver marks drop-off / delivery complete | DELIVERED | driver (must match assignedDriverId) | 3,600s | Updates driver wallet ledger, emits OrderStatusChanged, enables post-trip review (:3006). |
| PICKED_UP | Emergency Ops/Admin abort or > 3,600s unrecovered failure | CANCELLED / FAILED | admin / system | 3,600s | Escalates to CSKH (order_status_history + breadcrumbs) and issues customer refund. |

## 5. Architecture Views & Diagram Legends

All 8 diagrams in diagrams/ strictly use the FoodieGo v1 + GoFood v2 Canonical Legend:

•	Grey Solid Arrow (#475569): Synchronous HTTP/REST or WebSocket request/response.

•	Blue Solid Arrow (#2563EB): Data access (PostgreSQL 15 SQL or Redis 7 GEO / Fencing Lock commands).

•	Orange Dashed Arrow (#EA580C): Asynchronous domain/mobility events (RabbitMQ 3 or Redis Streams/PubSub).

•	Teal Accent Badge/Border (#0D9488): NEW in GoFood v2 (distinguishes GoFood mobility/isolation additions from FoodieGo v1 baseline containers).

### 5.1 View Inventory & Narratives

1.	C4 Level 1 — System Context (diagrams/c4-l1-context.png): Shows the GoFood Platform interacting with four human actors (Customer, Driver, Merchant/Restaurant, Operations/Admin) and three external systems (Payment PSP via HMAC-SHA256 webhooks, OSM / Leaflet Map Tiles for live tracking, and SMS / Push Gateway for notifications).

2.	C4 Level 2 — Container Diagram v2 (diagrams/c4-l2-container-v2.png): Extends FoodieGo.docx Figure 3 (Web SPA :80, API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005, PostgreSQL 15, RabbitMQ 3, Redis 7) with GoFood v2 containers: location-service (:4001), dispatch-matching-service (dispatcher-1 :4002, dispatcher-2 :4003), realtime-gateway (:4004), chat-review-service (:3006), and broker-geo-store (:4000) (Native Mode stand-in for redis:7-alpine :6379).

3.	C4 Level 3 — Component Diagram: dispatch-matching-service (diagrams/c4-l3-dispatch-component.png): Decomposes the critical matching container into 8 cohesive components: Order/Ride Consumer & Inbox, City Config Loader (cities.json), Surge Pricing Calculator, Geo-Matching Engine, Fencing-Token Lock Manager, State Machine Engine, Lease Reclaim & Timeout Sweeper, and Outbox / Event Publisher.

4.	Deployment View v2 (diagrams/deployment-view-v2.png): Contrasts the Production Multi-City Partitioned Topology (TLS edge + Load Balancer → API Gateway + city-partitioned danang and hue dispatchers + shared PostgreSQL 15 / RabbitMQ 3 / Redis 7) with the Local Prototype Dual-Mode Topology (Docker Compose Mode redis:7-alpine :6379 vs. Native Windows Multi-Process Mode broker-geo-store :4000).

5.	Sequence Diagram 1 — Peak Order Matching & Fencing-Token Lock (diagrams/seq-order-matching-lock.png): Traces QA-01 & QA-03: Customer places order → Order Service emits OrderCreated → dispatcher-1 (:4002) and dispatcher-2 (:4003) race for lock:order:{id} → dispatcher-1 acquires fencingToken = 1 and updates state (200 OK), while dispatcher-2 loses lock / fails CAS (409 Conflict) → realtime-gateway (:4004) pushes DriverMatched via WebSocket.

6.	Sequence Diagram 2 — 3,000-Driver GPS Stream, Coalescing & 45s Reconnect (diagrams/seq-gps-realtime-reconnect.png): Traces QA-06 & QA-02: 3,000 drivers emit GPS every 3s → location-service (:4001) coalesces latest coordinate per driverId → Redis GEOADD + Pub/Sub LocationUpdated → realtime-gateway (:4004) broadcasts to Leaflet map clients; mid-trip 45s signal loss keeps trip in PICKED_UP (DRIVER_OFFLINE_GRACE_MS = 120000), and buffered updates sync within <= 5s on reconnect.

7.	State Machine Diagram — Order & Ride Lifecycle (diagrams/state-machine-order-ride.png): Visualizes the full state table from Section 4 with actor roles, timeouts (120s, 900s, 3600s), and 120s offline grace window.

8.	Utility Tree (diagrams/utility-tree.png): Visual hierarchy mapping QA-01..QA-08 and highlighting the 5 (H,H) ASRs + QA-08 (M,H).

### 5.2 Protocol & Failure-Path Verification

| Self-Check Question: Pick any arrow on the Container/Sequence diagram: what is its protocol, is it synchronous or asynchronous, and what happens if the target fails? •	Example 1 — Order Service (:3003) → [Orange Dashed] → RabbitMQ 3 (OrderCreated): Asynchronous AMQP message published via PostgreSQL Transactional Outbox (FoodieGo.docx Sec. 6.3). If RabbitMQ is temporarily down, the outbox_events row stays PENDING in PostgreSQL and the outbox dispatcher retries every 1s once RabbitMQ recovers—0 lost orders. •	Example 2 — API Gateway (:3000) → [Grey Solid] → chat-review-service (:3006): Synchronous HTTP/REST request protected by a fail-fast timeout + circuit breaker. If :3006 crashes (QA-05), the gateway trips the circuit breaker and returns a graceful degraded state for chat/reviews while core checkout (:3003) and dispatch (:4002–:4003) continue unaffected (>= 99.9% availability). •	Example 3 — location-service (:4001) → [Blue Solid] → Redis 7 / broker-geo-store (GEOADD): Synchronous in-memory TCP command. Under extreme backpressure, location-service coalesces intermediate pings per driverId (ADR-009) so only the freshest coordinate hits the store. |
|---|

## 6. Architecture Diagrams (C4 Levels 1–3, Deployment & Sequences)

Figure 3: C4 Level 1 System Context Diagram: GoFood Platform interacting with Customer, Driver, Merchant, Ops/Admin, Payment PSP, OSM/Leaflet, and SMS/Push.

Figure 4: C4 Level 2 Container Diagram (v2): FoodieGo v1 Core Containers (:3000–:3005, PostgreSQL 15, RabbitMQ 3) extended with GoFood v2 Mobility & Isolation Containers (:4000–:4004, :3006).

Figure 5: C4 Level 3 Component Diagram: Internal 8-component decomposition of dispatch-matching-service (City Config, Surge Calculator, Geo-Matching, Fencing Lock, State Machine, Reclaim & Timeout Sweepers).

Figure 6: Deployment View v2: Production Multi-City Partitioned Topology (danang & hue) contrasted with Local Dual-Mode Prototype Topology (Docker Compose vs. Native Multi-Process).

Figure 7: Sequence View 1: Peak 800-Order Matching & Concurrent Dispatcher Race guarded by Monotonic Fencing-Token Lock + Conditional CAS (QA-01, QA-03).

Figure 8: Sequence View 2: 3,000-Driver GPS Stream (1,000 msg/s), Latest-Wins Coalescing & 45-Second Cellular Reconnect inside DRIVER_OFFLINE_GRACE_MS = 120,000 ms (QA-02, QA-06).

# Section 3. Architecture Decision Records (ADR-001 through ADR-009)

All nine Architecture Decision Records document ≥ 2 concrete alternatives with pros and cons, explicit ASR traceability, positive and negative consequences, and re-evaluation triggers. ADR-002 and ADR-005 are retained with Superseded status to preserve full M2 → M3 ATAM traceability into ADR-009 and ADR-008.

## 3.1 ADR-001: Hybrid Event-Driven Microservices Extending FoodieGo v1

•	Status: Accepted

•	Date: 2026-11-28 (M2 Baseline; reaffirmed in M3 v2)

•	Owner: Nguyễn Tấn Đức (Lead Architect & Prototype Lead)

•	Supersedes / Extends: Extends FoodieGo.docx Section 5.1 (Microservices + API Gateway + Choreography Saga)

### Context

GoFood must deliver real-time food delivery and motorbike ride-hailing in Da Nang (3,000 active drivers, 1,500 partner restaurants, 800-order/5-min lunch bursts, 1,000 GPS msg/s) and expand to Hue (hue) within 1 day—while preserving compatibility with our existing FoodieGo v1.0 platform (FoodieGo.docx: Web SPA :80, API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005, PostgreSQL 15, RabbitMQ 3, Redis 7). Our 3-member team must deliver and verify the architecture within a 15-week semester with zero licensing budget.

### Options Considered

1.	Option A: Extended Modular Monolith

◦	Pros: Simplest single-process deployment; zero network hops between ordering and matching; minimal boilerplate.

◦	Cons: Fails QA-05 (a crash or memory leak in chat/review or 1,000 msg/s GPS ingestion degrades core ordering); blocks horizontal independent scaling of dispatch matching (QA-01, QA-08); discards FoodieGo v1's existing microservices investment.

2.	Option B: Pure Clean-Slate Event-Driven Microservices (Full Rewrite + Kafka)

◦	Pros: Maximum theoretical decoupling and fine-grained scaling per sub-domain.

◦	Cons: Unrealistic for 3 developers in 15 weeks; breaks consistency with FoodieGo.docx SAD v1.0; risks creating a "10+ microservices sharing one database" distributed monolith; heavy Kafka/KRaft operational burden.

3.	Option C: Hybrid Event-Driven Microservices Extending FoodieGo v1 (Selected)

◦	Pros: Keeps FoodieGo v1 core services (:3000–:3005) intact (fixing R1–R6, R8 and R9), while adding only the mobility-critical containers (location-service :4001, dispatch-matching-service :4002/:4003, realtime-gateway :4004) and fault-isolated chat-review-service (:3006).

◦	Cons: Requires maintaining two messaging planes (RabbitMQ 3 + Redis Streams/PubSub) and strict cross-service API/event contracts.

### Decision

We adopt Hybrid Event-Driven Microservices Extending FoodieGo v1:

•	Keep FoodieGo v1 containers (Web SPA :80, API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005) for authentication, menus, cart/checkout, inventory reservation, and payments.

•	Add GoFood v2 Mobility & Isolation containers: location-service (:4001), horizontally replicated dispatch-matching-service (dispatcher-1 :4002, dispatcher-2 :4003), realtime-gateway (:4004), chat-review-service (:3006), and broker-geo-store (:4000 Native Mode / redis:7-alpine :6379 Docker Mode).

•	Isolate :3006 behind an API Gateway circuit breaker so social/chat failures never interrupt ordering (>= 99.9%).

### Consequences

#### Positive

•	Directly leverages FoodieGo v1's transactional outbox, inbox deduplication, and @foodiego/contracts, making a 3-person 15-week delivery realistic.

•	Physically isolates high-throughput GPS ingestion (1,000 msg/s) and dispatcher crash recovery (<= 10s) from checkout/inventory/payment processes.

•	Protects >= 99.9% core ordering availability when chat-review-service (:3006) degrades (QA-05).

#### Negative

•	Increases cross-container observability and contract-testing discipline across 10+ runtime processes.

•	Inherits FoodieGo v1's shared PostgreSQL instance (R7) for :3001–:3005 until schema-per-service migration is completed; GoFood v2 containers mitigate this by forbidding any SQL foreign keys into v1 tables.

### ASR Traceability

•	QA-01 (ASR-1 Performance): Enables independent horizontal scaling of dispatch-matching-service replicas.

•	QA-05 (Availability): Bulkhead isolation of chat-review-service (:3006) preserves ordering SLA.

•	QA-06 (ASR-5 Performance): Isolates location-service and realtime-gateway from CRUD HTTP pools.

•	QA-08 (Fault Tolerance): Multi-instance dispatch-matching-service survives single-container kill.

### Re-evaluation Triggers

•	10x Load Growth (30,000+ active drivers, > 10,000 GPS msg/s): Split Order Service and dispatch-matching-service onto dedicated database/cluster instances and evaluate migrating the Mobility Plane to a sharded Kafka/NATS JetStream cluster.

•	Organization Growth (> 3 independent teams): Enforce strict database-per-service physical separation (FoodieGo.docx ADR-0004, resolving R7).

## 3.2 ADR-002: Dual-Plane Message Broker (RabbitMQ Transactional + Redis Mobility)

•	Status: Superseded by ADR-009 (M3 ATAM v2 Update for RK-01)

•	Date: 2026-11-28 (M2 Baseline; superseded 2026-12-02)

•	Owner: Nguyễn Văn Chinh (Requirements Owner & Documentation Owner)

### Context

GoFood processes two fundamentally different event workloads:

1.	Transactional order/payment sagas (OrderCreated, RideRequested, DriverAssigned, OrderPendingReservation, InventoryReserved, ReservationFailed, InventoryReleased, PaymentRequested, PaymentAuthorized, PaymentFailed, OrderCancelled, ReleaseInventoryCommand, RefundPaymentCommand) requiring durability, transactional outbox, and DLQ replay (FoodieGo.docx Sec. 6.2–6.3).

2.	High-frequency real-time mobility telemetry (LocationUpdated at 1,000 msg/s, DriverMatched, OrderStatusChanged, SurgeUpdated) requiring sub-2s E2E fan-out (QA-06).

### Options Considered

1.	Option A: Single Broker — RabbitMQ 3 for All Events

◦	Pros: Only one broker technology to operate (FoodieGo.docx baseline).

◦	Cons: Pushing 86.4M transient GPS messages/day through durable AMQP queues risks disk I/O contention and head-of-line delays for financial/inventory saga messages.

2.	Option B: Single Broker — Apache Kafka for All Events

◦	Pros: High sequential throughput and unified event log.

◦	Cons: Requires replacing FoodieGo v1's existing RabbitMQ + Outbox/DLQ implementation (@foodiego/rabbit) and operating KRaft/Kafka within a 3-person team budget.

3.	Option C: Dual-Plane Broker — RabbitMQ 3 (Transactional) + Redis Streams/PubSub (Mobility) (Selected in v1)

◦	Pros: Uses technologies already deployed in FoodieGo.docx (TC-04); separates durable ACID sagas from fast in-memory location fan-out.

◦	Cons: Two broker semantics to maintain; v1 lacked explicit GPS backpressure/coalescing, exposing RK-01 during M3 ATAM.

### Decision (v1)

Adopt a Dual-Plane Message Broker architecture:

•	Transactional Plane (RabbitMQ 3): Carries all order/inventory/payment saga events and commands using at-least-once delivery + transactional outbox + idempotent inbox (inbox_events) + DLQ replay.

•	Mobility Plane (Redis Streams/PubSub): Carries LocationUpdated, DriverMatched, OrderStatusChanged, and SurgeUpdated.

(Superseded in M3 by ADR-009, which adds bounded latest-wins GPS coalescing and isolated priority handling for DriverMatched/OrderStatusChanged to eliminate RK-01 head-of-line lag.)

### Consequences

#### Positive

•	Zero new broker infrastructure beyond FoodieGo v1's RabbitMQ 3 and Redis 7.

•	Protects checkout and payment sagas from 1,000 msg/s GPS ingress churn.

#### Negative

•	In v1, unbounded Redis PubSub/Stream buffering inside location-service and realtime-gateway allowed slow consumers or burst spikes to queue stale GPS coordinates, threatening QA-06's <= 2,000 ms SLA (RK-01).

•	Requires maintaining two distinct serialization/observability paths across AMQP and Redis.

### ASR Traceability

•	QA-01 (ASR-1 Performance): Keeps transactional matching/saga queues uncluttered.

•	QA-06 (ASR-5 Performance): Enables high-throughput in-memory mobility messaging.

### Re-evaluation Triggers

•	Triggered in M3 ATAM (RK-01): Replaced by ADR-009 to add adaptive GPS backpressure, per-driver latest-wins coalescing, and priority isolation between LocationUpdated and control events.

•	Future Trigger: Multi-region cross-datacenter event replication (> 50,000 drivers) would motivate evaluating Kafka / NATS JetStream for cross-region log streaming.

## 3.3 ADR-003: Geospatial Indexing — Redis GEO + City/Grid Partitioning

•	Status: Accepted

•	Date: 2026-11-28 (M2 Baseline; reaffirmed in M3 v2)

•	Owner: Nguyễn Tấn Đức (Lead Architect & Prototype Lead)

### Context

During lunch peaks (800 orders in 5 minutes, QA-01) and continuous fleet telemetry (3,000 drivers × 1 ping / 3s = 1,000 msg/s, QA-06), GoFood must update driver positions in real time, query nearest available drivers across expanding radii (2 km → 5 km → 8 km), compute zone surge multipliers (demand/supply > 1.5), and isolate danang from hue (QA-04). FoodieGo.docx Section 10 explicitly warns that all services share a single PostgreSQL 15 instance (max_connections=1000).

### Options Considered

1.	Option A: PostgreSQL / PostGIS (ST_DWithin + GiST Index)

◦	Pros: ACID relational queries, native polygon support, SQL joins with driver profiles.

◦	Cons: 1,000 updates/s (86.4M/day) causes severe MVCC dead-tuple bloat, WAL churn, and GiST index locking on FoodieGo's shared PostgreSQL instance, degrading checkout (QA-01).

2.	Option B: In-Process Application Geohash / H3 Grid

◦	Pros: Zero network hop for single-node lookups.

◦	Cons: Stateful in-process index breaks horizontal scaling across dispatcher-1 (:4002) and dispatcher-2 (:4003) (QA-03, QA-08) unless complex gossip/sharding sync is built.

3.	Option C: Redis GEO (GEOADD / GEOSEARCH) + City/Grid Key Partitioning (Selected)

◦	Pros: Sub-millisecond in-memory O(log N) updates and radius queries; shared state across all dispatcher replicas; uses Redis 7 already present in FoodieGo v1 (TC-04); trivial city isolation via key prefix geo:drivers:{cityId} (< 1 MB RAM for 3,000 drivers).

◦	Cons: Ephemeral in-memory store (cannot hold unbounded historical GPS trails); basic circular radius rather than street-network routing distance (mitigated by ADR-007 and road-factor ETA estimation).

### Decision

We adopt Redis GEO with City and Grid Partitioning:

•	Hot Driver Index: location-service (:4001) writes active driver coordinates to city-partitioned Redis sorted-set geo keys: geo:drivers:danang, geo:drivers:hue (GEOADD), plus driver availability/heartbeat metadata in driver:meta:{cityId}:{driverId}.

•	Expanding Radius Matching: dispatch-matching-service queries GEOSEARCH geo:drivers:{cityId} FROMLONLAT lng lat BYRADIUS {2|5|8} km ASC COUNT 10.

•	Surge Grid Partitioning: Supply and demand counters are bucketed by surge:{cityId}:{gridX}:{gridY} (cities.json grid resolution) to trigger SurgeUpdated when demand/supply > 1.5.

### Consequences

#### Positive

•	Sustains 1,000+ msg/s writes and < 2 ms radius searches (QA-01, QA-06) while keeping PostgreSQL free for ACID order/payment transactions.

•	Total memory for 3,000 drivers in Da Nang is ~384 KB (< 1 MB) (FoodieGo.docx Table 16 budgets < 100 MB Redis total).

•	Guarantees strict danang vs. hue data isolation by key namespace (QA-04).

#### Negative

•	Redis GEO measures straight-line (Haversine) distance rather than actual Da Nang/Hue bridge/road routing distance (acceptable for initial candidate ranking; ETA uses conservative urban speed factor).

•	Requires location-service / driver heartbeats to re-populate Redis GEO within 3s if Redis restarts (non-critical because location-service continuously refreshes active drivers every 3s).

### ASR Traceability

•	QA-01 (ASR-1 Performance): Enables p95 <= 10s matching during 800-order bursts and zone surge detection.

•	QA-04 (ASR-4 Scalability): Clean geo:drivers:{cityId} partitioning prevents cross-city leaks.

•	QA-06 (ASR-5 Performance): Absorbs 1,000 msg/s without blocking relational DBs.

### Re-evaluation Triggers

•	10x Fleet Scale (> 30,000 drivers in one city or > 10 cities): Shard Redis into dedicated Redis Cluster / per-city Redis instances referenced by cities.json connection config.

•	Road-Graph ETA Requirement: Pair Redis GEO pre-filtering (top-10 nearest) with an OSRM/Valhalla road-distance matrix re-ranker.

## 3.4 ADR-004: Real-Time Client Channel — WebSocket + Redis Pub/Sub Backplane

•	Status: Accepted (Supersedes FoodieGo v1 HTTP polling in FoodieGo.docx Section 1.2)

•	Date: 2026-11-28 (M2 Baseline; reaffirmed in M3 v2)

•	Owner: Nguyễn Văn Chinh (Requirements Owner & Documentation Owner)

### Context

In FoodieGo.docx Section 1.2 (Out of scope), clients polled the order REST API because real-time push (WebSocket/SSE) and live GPS tracking were omitted. GoFood requires live driver position tracking on a customer/ops Leaflet web map with end-to-end latency p95 <= 2,000 ms at 1,000 GPS msg/s (QA-06), immediate push of DriverMatched, OrderStatusChanged, and SurgeUpdated, and clean reconnect synchronization after a 45-second driver cellular drop (QA-02).

### Options Considered

1.	Option A: HTTP Short/Long Polling (FoodieGo v1 Baseline)

◦	Pros: Stateless through Nginx and API Gateway; trivial client fallback.

◦	Cons: Polling every 1–2s across thousands of active customers/drivers floods API Gateway with redundant HTTP headers and empty 200 responses, breaking QA-06 and saturating gateway rate limits (FoodieGo.docx Sec. 11.2).

2.	Option B: Server-Sent Events (SSE)

◦	Pros: Built-in browser EventSource auto-reconnect (Last-Event-ID); works over plain HTTP/1.1+.

◦	Cons: Unidirectional (server → client only); drivers still require separate HTTP requests for 3s GPS pings and ACKs; HTTP/1.1 6-connection-per-origin browser limits affect multi-tab Ops/Dispatch consoles.

3.	Option C: WebSocket (WS /ws) + Redis Pub/Sub Backplane (Selected)

◦	Pros: Full-duplex persistent frames with ~2–6 byte framing overhead; achieves sub-second push (p95 <= 2,000 ms); Redis Pub/Sub backplane lets multiple realtime-gateway (:4004) instances broadcast to room subscribers (city:danang, city:hue, order:{id}) without sticky-session single points of failure.

◦	Cons: Requires explicit client heartbeat, exponential-backoff reconnect, and sequence-based delta replay (sinceSeq) on disconnect.

### Decision

We adopt WebSocket (WS /ws via realtime-gateway :4004) backed by Redis Pub/Sub:

•	realtime-gateway (:4004) exposes /ws for live map/order subscriptions (plus / serving the Leaflet tracking UI) and subscribes to city/order channels on Redis Pub/Sub (broker-geo-store :4000 in Native Mode, redis:7-alpine :6379 in Docker Mode).

•	Clients authenticate via JWT handshake and subscribe to scoped rooms (city:{cityId}, order:{orderId}).

•	On network drop (QA-02), clients buffer outbound deltas locally, reconnect with exponential backoff + jitter, and send sinceSeq to synchronize missed OrderStatusChanged events within <= 5s.

### Consequences

#### Positive

•	Supersedes FoodieGo v1 polling (FoodieGo.docx Sec. 1.2) and satisfies QA-06 (p95 <= 2,000 ms E2E display latency).

•	Stateless horizontal scaling of realtime-gateway via Redis Pub/Sub eliminates sticky-session lock-in.

•	Supports both live Leaflet fleet maps and instant order state updates over one lightweight channel.

#### Negative

•	Stateful TCP/WS connections require connection limits, idle-socket pruning, and backpressure protection (ADR-009) when a slow browser stops reading frames.

•	Proxies/load balancers in production Deployment View must configure Upgrade: websocket and extended idle timeouts.

### ASR Traceability

•	QA-06 (ASR-5 Performance): Delivers p95 <= 2,000 ms E2E WebSocket map latency.

•	QA-02 (ASR-2 Reliability): Reconnect sinceSeq protocol enables <= 5s state sync after 45s drop.

•	QA-04 (ASR-4 Scalability): Scoped city:{cityId} channels isolate danang and hue streams.

### Re-evaluation Triggers

•	> 50,000 Concurrent WebSocket Clients on Single Gateway: Horizontally scale realtime-gateway pods behind an L4/L7 WS-aware load balancer and shard Redis Pub/Sub channels by cityId + modulo bucket (city:danang:shard-{0..3}).

•	Strict Mobile Battery Optimization: Offer optional HTTP/2 gRPC or MQTT-over-WS binary telemetry encoding (Protobuf) instead of JSON frames.

## 3.5 ADR-005: Anti-Double-Assignment — Basic Redis SET NX Lock

•	Status: Superseded by ADR-008 (M3 ATAM v2 Update for RK-02)

•	Date: 2026-11-28 (M2 Baseline; superseded 2026-12-02)

•	Owner: Nguyễn Thế Huy (QA/Test Lead & Prototype Co-Lead)

### Context

To meet QA-01 (800 orders in 5 minutes) and QA-08 (surviving a dispatcher process kill), GoFood runs multiple concurrent instances of dispatch-matching-service (dispatcher-1 :4002, dispatcher-2 :4003). Without coordination, two dispatchers reading the same SEARCHING_DRIVER order can simultaneously match it to two different drivers (QA-03: double_assigned = 0).

### Options Considered

1.	Option A: Single Active Dispatcher Leader Only

◦	Pros: Zero race conditions inside matching memory.

◦	Cons: Fails QA-08 (hard-killing the sole dispatcher halts all matching until process supervisor restarts it, exceeding <= 10s recovery) and limits throughput to one Node.js event loop.

2.	Option B: PostgreSQL SELECT ... FOR UPDATE Row Lock

◦	Pros: Strong ACID serialization (FoodieGo.docx Sec. 6.1).

◦	Cons: Holds database transactions open across network calls to Redis GEO and driver-offer notifications, exhausting FoodieGo's shared PostgreSQL connection pool during 800-order bursts.

3.	Option C: Basic Redis SET lock:order:{id} {dispatcherId} NX PX 15000 (Selected in v1)

◦	Pros: Fast (< 1 ms), offloads lock contention from PostgreSQL, easy to implement in M2.

◦	Cons: Vulnerable to GC/network-pause stale writes (RK-02) and passive 15s TTL waits exceeding QA-08's <= 10s reclaim budget.

### Decision (v1)

In Architecture v1, dispatchers acquire a basic Redis mutex SET lock:order:{orderId} {dispatcherId} NX PX 15000 before selecting a driver and writing ASSIGNED.

(Superseded in M3 ATAM by ADR-008 after RK-02 exposed split-brain stale-writer hazards and slow passive TTL recovery.)

### Consequences

#### Positive

•	Offloaded concurrent lock contention from shared PostgreSQL 15 to Redis 7.

•	Blocked naive simultaneous lock acquisition in normal operation.

#### Negative

•	Stale-Writer Race (RK-02): If dispatcher-1 pauses > 15s (GC/stall) after acquiring the lock, dispatcher-2 acquires a new lock and assigns Driver B; dispatcher-1 then wakes up unaware its lock expired and overwrites Driver A.

•	Slow Crash Recovery: A fixed 15,000 ms TTL breaches QA-08's <= 10s reclaim target when dispatcher-1 is hard-killed (SIGKILL).

### ASR Traceability

•	QA-03 (ASR-3 Reliability): Initial v1 guard against concurrent double-assignment.

•	QA-08 (Fault Tolerance): Exposed insufficiency of passive TTL during crash testing.

### Re-evaluation Triggers

•	Triggered in M3 ATAM (RK-02): Replaced by ADR-008, which introduces monotonic fencing tokens, conditional compare-and-set (CAS) state writes, and an active Heartbeat + Lease Reclaim Sweeper (<= 10s).

## 3.6 ADR-006: Multi-City Config-Driven Partitioning (danang → hue)

•	Status: Accepted

•	Date: 2026-11-28 (M2 Baseline; reaffirmed in M3 v2)

•	Owner: Nguyễn Tấn Đức (Lead Architect & Prototype Lead)

### Context

GoFood launches in Da Nang (danang) with 3,000 drivers and 1,500 restaurants, and must expand to Hue (hue) in <= 1 engineering day with 0 core logic edits and 0 cross-city matching leaks (QA-04 / ASR-4). Hardcoding Da Nang bounding coordinates, surge rules, or single-global Redis keys would force code forks or risky production patches for every new city.

### Options Considered

1.	Option A: Separate Codebase / Git Branch Deployment per City

◦	Pros: Full runtime isolation; customized business logic per city.

◦	Cons: Violates QA-04 (<= 1 day without code changes); causes severe maintenance drift across bug fixes for a 3-person team.

2.	Option B: Database-Stored Dynamic City Rules Table Only (Shared Global Geo-Index)

◦	Pros: Admin UI edits without container restart.

◦	Cons: Still requires cityId filtering on every geo query; a missing filter leaks drivers across cities; shares hot index keys across cities.

3.	Option C: Declarative cities.json Config + Mandatory cityId Key/Topic Partitioning (Selected)

◦	Pros: Every city (danang, hue) is declared in cities.json (bounding box minLat/maxLat/minLng/maxLng, grid resolution, search radii [2, 5, 8], surge threshold 1.5, fare parameters); Redis GEO (geo:drivers:{cityId}), surge keys (surge:{cityId}:*), and WS rooms (city:{cityId}) are structurally partitioned by cityId. Onboards hue in hours via config + container env deployment.

◦	Cons: Adding a city requires schema-validating cities.json and reloading/starting city-scoped workers; overlapping bounding boxes must be prevented at validation time (RK-04).

### Decision

We adopt Config-Driven Multi-City Partitioning via cities.json:

•	All city-specific parameters (bounding box, center coordinates, search radii 2 -> 5 -> 8 km, surge threshold 1.5, fare rules) live exclusively in cities.json loaded by City Config Loader at startup with strict JSON schema & non-overlapping bounding-box checks (RK-04 mitigation).

•	location-service, dispatch-matching-service, and realtime-gateway enforce cityId validation at ingress (400 Bad Request for out-of-bounds or cross-city pickup/dropoff) and derive isolated namespaces: geo:drivers:{cityId}, lock:order:{cityId}:{orderId}, city:{cityId}.

### Consequences

#### Positive

•	Onboarding hue requires only adding the hue entry to cities.json and launching/routing workers—0 core code edits, well under 1 day (QA-04).

•	Structural key namespacing (geo:drivers:danang vs geo:drivers:hue) makes cross-city driver matching impossible by construction.

•	Query complexity stays O(log N_city) per city regardless of total multi-city fleet size.

#### Negative

•	Cross-city trips (e.g., Da Nang → Hue inter-province rides) are explicitly rejected unless a dedicated inter-city corridor config is added later.

•	Misconfigured coordinates in cities.json could disable a city if startup schema validation were bypassed (mitigated by fail-fast schema checks in CI and boot).

### ASR Traceability

•	QA-04 (ASR-4 Scalability / Modifiability): Directly achieves <= 1 day onboarding, 0 core edits, 0 cross-city leaks.

•	QA-01 (ASR-1 Performance): Keeps geo:drivers:{cityId} index size bounded per city.

### Re-evaluation Triggers

•	> 10 Active Cities or Cross-Border Data Residency: Extend cities.json with a per-city redisUrl / dbShard field so large cities (hcmc, hanoi) route to dedicated Redis/PostgreSQL clusters with zero application logic changes.

•	Inter-City Corridor Rides (Da Nang ↔ Hue): Add a corridors configuration map allowing explicit multi-city handoff zones.

## 3.7 ADR-007: Ephemeral Hot GPS + Sampled Cold Trip Breadcrumb Retention

•	Status: Accepted

•	Date: 2026-11-28 (M2 Baseline; reaffirmed in M3 v2)

•	Owner: Nguyễn Văn Chinh (Requirements Owner & Documentation Owner)

### Context

At 3,000 active drivers reporting GPS every 3 seconds (1,000 msg/s, ~200 B/msg), raw location telemetry generates 86.4M messages/day = 17.28 GB/day (24h full-fleet ceiling) or 30.24M messages/day = 6.05 GB/day (14h window at 60% average duty). Storing every raw ping in FoodieGo's single PostgreSQL 15 instance (FoodieGo.docx Sec. 10) would overwhelm disk I/O (~518 GB/month raw) and violate Vietnam Decree 13/2023/ND-CP data minimization and retention rules (FoodieGo.docx Table 8 Legal, R10). Yet Customer Support and Accounting still need verifiable route evidence when resolving delivery disputes.

### Options Considered

1.	Option A: Store All Raw 3-Second GPS Pings in PostgreSQL

◦	Pros: Full forensic history; simple SQL queries.

◦	Cons: Explicitly identified as a Topic 3 anti-pattern ("storing every driver location update in a relational database"); adds ~17.28 GB/day raw + index bloat to shared PostgreSQL and creates Decree 13/2023 privacy risk for idle drivers off-trip.

2.	Option B: Purely Ephemeral In-Memory GPS Only (Zero Historical Retention)

◦	Pros: Minimal storage (< 1 MB RAM) and zero historical location PII.

◦	Cons: Leaves Customer Support unable to verify route/arrival disputes after a trip finishes (DELIVERED / CANCELLED).

3.	Option C: Ephemeral Hot Redis GEO + Sampled Cold Active-Trip Breadcrumbs with 30-Day TTL (Selected)

◦	Pros: Live matching and map tracking read only latest driver positions from Redis GEO (< 1 MB RAM); cold storage records downsampled 15–30s breadcrumbs ONLY while an order/ride is active (ASSIGNED / PICKED_UP) (~10x–20x smaller, < 60 MB/day), auto-purged after 30 days for Decree 13/2023 compliance.

◦	Cons: Idle cruising routes (when driver is not assigned to an order) are not archived; requires a scheduled TTL purge worker.

### Decision

We adopt a Two-Tier Hot/Cold Location Storage Strategy:

1.	Hot Tier (Redis GEO + Hash): Stores only the latest coordinate per online driver (GEOADD geo:drivers:{cityId} ...) with a short presence TTL. Total memory for 3,000 drivers stays < 1 MB.

2.	Cold Tier (Sampled Trip Breadcrumbs): Only when a driver is in ASSIGNED or PICKED_UP for a specific orderId, location-service samples 1 coordinate every 15–30 seconds (or ≥ 50m displacement) into an append-only trip_breadcrumbs store partitioned by day.

3.	Decree 13/2023 Compliance (R10 Fix): Idle driver movement is never persisted; active-trip breadcrumbs carry an automated 30-day retention TTL purge policy, separated from financial/state ledgers (order_status_history, payments).

### Consequences

#### Positive

•	Cuts daily location persistence from 17.28 GB/day (24h raw) / 6.05 GB/day (14h active) down to < 60 MB/day (~99% reduction), preserving PostgreSQL headroom.

•	Satisfies Vietnam Decree 13/2023/ND-CP data minimization by never archiving off-duty driver location history and auto-expiring trip trails after 30 days.

•	Provides sufficient route evidence for Customer Support dispute resolution (UC-09, UC-10).

#### Negative

•	Post-trip analytics cannot reconstruct second-by-second idle driver cruising heatmaps (heatmaps must be aggregated in streaming windows before discard).

•	Requires maintaining a daily partition-drop / TTL cleanup job.

### ASR Traceability

•	QA-06 (ASR-5 Performance): Keeps hot writes in Redis RAM (< 1 MB), avoiding DB I/O bottlenecks at 1,000 msg/s.

•	BG-05 / Legal (LC-01): Enforces Decree 13/2023/ND-CP retention limits (FoodieGo.docx R10 closure).

### Re-evaluation Triggers

•	10x Order Volume (> 50,000 trips/day) or ML ETA Training: Export anonymized, PII-stripped sampled breadcrumbs to a dedicated Time-Series DB (TimescaleDB) or compressed Parquet object storage instead of PostgreSQL tables.

•	Regulatory Audit Change: Adjust the 30-day TTL parameter in retention config if Vietnam transport/tax regulations mandate longer commercial trip logs.

## 3.8 ADR-008: Fencing-Token Distributed Lock + Lease Heartbeat & Reclaim Sweeper

•	Status: Accepted (Supersedes ADR-005 — M3 ATAM v2 Fix for RK-02)

•	Date: 2026-12-02 (M3 ATAM Revision)

•	Owner: Nguyễn Tấn Đức (Lead Architect & Prototype Lead)

### Context

During M3 ATAM evaluation of QA-03 (concurrent dispatchers racing on the same order) and QA-08 (hard-kill of dispatcher-1 :4002 mid-800-order burst), basic Redis SET NX locks (ADR-005) exposed RK-02:

1.	Stale-writer double-assignment: If dispatcher-1 stalls (GC pause / network hiccup) beyond lock TTL, dispatcher-2 acquires the lock and assigns Driver B, and then stalled dispatcher-1 wakes up and overwrites Driver A.

2.	Slow orphan recovery: Waiting passively for a 15s TTL violates QA-08's <= 10s failover reclaim requirement.

### Options Considered

1.	Option A: Basic Redis SET NX with Shorter TTL (e.g., 5s) Only

◦	Pros: Reduces passive wait below 10s.

◦	Cons: Shorter TTL increases the probability of legitimate matching work exceeding TTL during minor GC pauses, making stale-writer double-assignments (RK-02) even more likely!

2.	Option B: Pessimistic PostgreSQL SELECT FOR UPDATE + Version Column

◦	Pros: Strong DB-level serialization.

◦	Cons: Ties matching lock contention directly to FoodieGo's single PostgreSQL pool (max_connections=1000), hurting checkout latency under 800-order peaks (QA-01).

3.	Option C: Monotonic Fencing-Token Lock + Conditional CAS + Lease Heartbeat & Reclaim Sweeper (Selected)

◦	Pros: Monotonic fencingToken (INCR fence:order:{orderId}) combined with conditional compare-and-set (currentToken < incomingToken and status === 'SEARCHING_DRIVER') makes stale-writer double-assignment mathematically impossible (double_assigned = 0). Active dispatcher heartbeats (every 1.5s, lease TTL 4.5s–5s) + Reclaim Sweeper (every 1s) detect crashed dispatchers and reclaim orphaned orders in <= 10s (QA-08).

◦	Cons: Requires atomic Lua/store CAS execution and a background heartbeat + sweeper loop inside each dispatcher.

### Decision

We supersede ADR-005 and adopt Fencing-Token Distributed Locks with Heartbeat & Reclaim Sweeper:

1.	Atomic Lock + Monotonic Fencing Token: Acquiring lock:order:{cityId}:{orderId} atomically increments fence:order:{orderId} and returns { owner: dispatcherId, fencingToken, leaseExpiresAt }.

2.	Conditional CAS State Write: Transitioning SEARCHING_DRIVER -> ASSIGNED succeeds only if order.status === 'SEARCHING_DRIVER' and incomingToken > order.lastFencingToken. Any stale/paused dispatcher holding an older token receives 409 Conflict and aborts cleanly (double_assigned = 0).

3.	Heartbeat & Reclaim Sweeper (<= 10s): Every dispatcher renews a lightweight instance heartbeat key (dispatcher:hb:{id}, TTL 4,000 ms, renewed every 1,000 ms). Any surviving dispatcher (dispatcher-2 :4003) runs a Reclaim Sweeper every 1,000 ms that detects dead dispatcher heartbeats or expired order leases, increments fencingToken, and immediately re-dispatches orphaned orders well inside <= 10s.

### Consequences

#### Positive

•	Eliminates RK-02: guarantees double_assigned = 0 even under arbitrary process pauses or clock skew (QA-03).

•	Guarantees <= 10s crash failover with 0 lost orders when dispatcher-1 is hard-killed mid-burst (QA-08).

•	Keeps lock coordination in Redis / broker-geo-store, shielding PostgreSQL from matching lock contention (QA-01).

#### Negative

•	Adds ~1–2 ms lock/CAS coordination overhead per match and requires testing Lua/atomic CAS semantics in both Native Mode (broker-geo-store) and Docker Mode (redis:7-alpine).

•	Adds background heartbeat and sweeper timers that must be cleanly shut down during graceful exits.

### ASR Traceability

•	QA-03 (ASR-3 Reliability): Enforces double_assigned = 0 via fencing token + CAS.

•	QA-08 (Fault Tolerance): Reclaims crashed dispatcher leases in <= 10s.

•	QA-01 (ASR-1 Performance): Supports parallel horizontal dispatchers without DB lock bottlenecks.

### Re-evaluation Triggers

•	Multi-Region Active-Active Redis: Single-instance Redis fencing tokens rely on a single authoritative Redis primary per city. Multi-region active-active dispatch would require Redlock/etcd/Raft-backed lease consensus (etcd or PostgreSQL serializable lease table per region).

## 3.9 ADR-009: Adaptive GPS Backpressure & Latest-Wins Coalescing with Isolated Broker Planes

•	Status: Accepted (Supersedes ADR-002 — M3 ATAM v2 Fix for RK-01)

•	Date: 2026-12-02 (M3 ATAM Revision)

•	Owner: Nguyễn Tấn Đức (Lead Architect & Prototype Lead)

### Context

During M3 ATAM analysis of QA-06 (3,000 drivers × 1 GPS/3s = 1,000 msg/s, E2E WS map latency p95 <= 2,000 ms) and QA-01 (800 orders in 5 min), ADR-002's unthrottled Mobility Plane revealed RK-01:

•	Under transient CPU spikes, GC stalls, or slow WebSocket browser subscribers, queueing every raw LocationUpdated coordinate creates head-of-line lag, causing customer maps to display positions several seconds old (> 2,000 ms) and delaying critical control events (DriverMatched, OrderStatusChanged).

### Options Considered

1.	Option A: Unbounded FIFO Queuing with Auto-Scaling Consumers (ADR-002 v1)

◦	Pros: Never drops an intermediate GPS point.

◦	Cons: When ingress temporarily exceeds consumer drain rate, FIFO queues build standing backlog latency (> 2,000 ms breach of QA-06), displaying stale driver locations even after capacity recovers.

2.	Option B: Hard Rate-Limit / HTTP 429 Reject Driver Pings on Load

◦	Pros: Protects server memory.

◦	Cons: Forces driver devices to retry or drop connectivity state, interfering with accurate presence/grace monitoring (QA-02).

3.	Option C: Bounded Per-Driver Latest-Wins Coalescing + Isolated Control vs. Telemetry Lanes (Selected)

◦	Pros: Recognizes that LocationUpdated is an overwriteable state snapshot, not an incremental ledger. location-service (:4001) and realtime-gateway (:4004) coalesce pending updates in a bounded Map<driverId, latestPing> per flush tick (50–100 ms), dropping superseded coordinates while never dropping DriverMatched, OrderStatusChanged, or RabbitMQ transactional events.

◦	Cons: Intermediate GPS ticks during heavy saturation are intentionally coalesced (not rendered on the live map); mitigated for audit by sampled active-trip breadcrumbs (ADR-007).

### Decision

We supersede ADR-002 and harden the Dual-Plane Broker with Adaptive GPS Backpressure & Latest-Wins Coalescing:

1.	Strict Plane & Lane Separation:

◦	Transactional Plane (RabbitMQ 3): Exclusively handles ACID saga events (OrderCreated, RideRequested, DriverAssigned, OrderPendingReservation, InventoryReserved, ReservationFailed, InventoryReleased, PaymentRequested, PaymentAuthorized, PaymentFailed, OrderCancelled, ReleaseInventoryCommand, RefundPaymentCommand) with at-least-once + outbox/inbox + DLQ. Never carries GPS telemetry.

◦	Mobility Control Lane (Redis Streams / High-Priority PubSub): Carries DriverMatched, OrderStatusChanged, SurgeUpdated with sequence IDs (seq) and zero coalescing/dropping.

◦	Mobility Telemetry Lane (LocationUpdated): Uses Latest-Wins Coalescing inside location-service (:4001) and per-room/per-socket backpressure guards inside realtime-gateway (:4004).

2.	Latest-Wins Coalescing Mechanics:

◦	Incoming pings update an in-memory map pendingByDriver.set(driverId, latestPayload) (recording coalescedCount metrics whenever a newer ping overwrites an un-flushed ping for the same driverId).

◦	A short micro-batch flush loop writes latest positions to Redis GEO and broadcasts coalesced batches over Pub/Sub → WebSocket, capping worst-case queue depth at O(number of active drivers) (<= 3,000 entries) rather than O(unbounded time × 1,000/s).

3.	Slow WS Client Protection: If a browser client's socket bufferedAmount exceeds threshold, realtime-gateway skips intermediate LocationUpdated frames for that slow client while always delivering DriverMatched and OrderStatusChanged.

### Consequences

#### Positive

•	Eliminates RK-01: bounds E2E WebSocket map latency well inside p95 <= 2,000 ms even under burst congestion (QA-06).

•	Ensures DriverMatched and OrderStatusChanged control notifications never wait behind thousands of queued GPS pings (QA-01, QA-02).

•	Exposes observable coalescedCount telemetry so Ops can detect saturation without crashing nodes.

#### Negative

•	Under severe saturation, customers see smoother jumps between latest coordinates rather than every intermediate 3s point (desirable UX trade-off for live maps).

•	Requires careful separation in code so critical control events bypass the coalescing map.

### ASR Traceability

•	QA-06 (ASR-5 Performance): Guarantees >= 1,000 msg/s ingestion and p95 <= 2,000 ms E2E map latency under load.

•	QA-01 (ASR-1 Performance): Protects DriverMatched and transactional saga queues from GPS interference.

•	QA-02 (ASR-2 Reliability): Ensures OrderStatusChanged reconnect sync (<= 5s) is never starved by telemetry queues.

### Re-evaluation Triggers

•	High-Frequency Autonomous/Fleet Telemetry (> 10,000 msg/s across multiple cities): Partition location-service by cityId / consistent-hashed driverId shards and deploy a dedicated Redis Stream cluster exclusively for the Mobility Plane.

# Section 4. Milestone 3: Shortened ATAM Evaluation, v2 Evolution & FoodieGo R1–R10 Closure

## 1. Sensitivity Points vs. Trade-off Points

| Self-Check Question: Distinguish a Sensitivity Point from a Trade-off Point using concrete examples from GoFood. •	A Sensitivity Point (S) is an architectural parameter or mechanism where a small change strongly drives one quality attribute (e.g., S1: GPS coalescing flush interval / queue depth directly determines E2E map latency QA-06). •	A Trade-off Point (T) is a decision point affecting two or more quality attributes in opposite directions (e.g., T2: DRIVER_OFFLINE_GRACE_MS = 120000 improves Reliability (QA-02) by surviving 45s cellular drops, while simultaneously worsening Recovery Speed / Staleness if a driver truly abandons a trip). |
|---|

## 2. Shortened ATAM Analysis of Top 3 ASR Groups

### 2.1 Analysis 1 — Peak Burst Matching & Surge (QA-01 / ASR-1) + GPS Stream Coupling (QA-06)

•	Scenario: At 12:00 lunch peak, 800 orders arrive within 5 minutes while 3,000 drivers stream 1 GPS ping every 3 seconds (1,000 msg/s).

•	v1 Design Evaluated: Dual-plane broker (ADR-002) with unbounded Redis Streams/PubSub queues feeding location-service → realtime-gateway and dispatch-matching-service querying Redis GEO (ADR-003).

•	Findings:

◦	Sensitivity Point S1: Redis GEO query radius schedule (2 km → 5 km → 8 km) and surge zone grid granularity directly control matching time (QA-01) and match success rate.

◦	Sensitivity Point S2: Unbounded LocationUpdated ingress buffer size directly determines E2E WebSocket tail latency (QA-06) under transient CPU/network spikes.

◦	Trade-off Point T1: GPS Queue Retention vs. Map Freshness — Retaining every queued GPS coordinate preserves full movement history, whereas coalescing to latest-wins per driver drops stale intermediate coordinates (ADR-009) to keep live map p95 <= 2,000 ms.

◦	Risk RK-01 (High): In Architecture v1 (ADR-002), an unbounded GPS burst or slow WebSocket consumer causes head-of-line queueing in location-service / realtime-gateway, spiking E2E map latency above 2,000 ms and starving DriverMatched pushes.

◦	Non-Risk NR-01: Memory footprint of Redis GEO for 3,000 active drivers (~384 KB < 1 MB) is negligible compared to Redis 7 host capacity (FoodieGo.docx Sec. 7.1).

### 2.2 Analysis 2 — Concurrent Dispatcher Race & Crash Failover (QA-03 / ASR-3 & QA-08)

•	Scenario: dispatcher-1 (:4002) and dispatcher-2 (:4003) concurrently process the same SEARCHING_DRIVER order, and dispatcher-1 is hard-killed (SIGKILL / docker stop) mid-burst.

•	v1 Design Evaluated: Basic Redis SET key value NX PX 15000 distributed lock (ADR-005) without monotonic fencing tokens or active lease reclaim.

•	Findings:

◦	Sensitivity Point S3: Lock TTL (leaseMs) and Reclaim Sweeper interval directly control QA-08 failover recovery time (<= 10s).

◦	Sensitivity Point S4: DRIVER_OFFLINE_GRACE_MS (120,000 ms) directly controls whether a 45s cellular blackout triggers false cancellation (QA-02).

◦	Trade-off Point T2: Lock TTL / Offline Grace Duration vs. Failover Speed — Longer lease TTLs (15s–30s) prevent premature lock expiry during GC pauses, but slow down QA-08 crash recovery beyond 10s; shorter leases (5s) with active heartbeats meet <= 10s recovery at the cost of extra Redis heartbeat traffic.

◦	Risk RK-02 (High): Under v1's basic SET NX lock (ADR-005), if dispatcher-1 stalls (long GC pause or network partition) past TTL, dispatcher-2 acquires the lock and assigns Driver B, and then stalled dispatcher-1 wakes up and still writes Driver A (double-assignment!). Also, without a Reclaim Sweeper, a hard-killed dispatcher leaves orphaned SEARCHING_DRIVER leases until full order expiry.

◦	Risk RK-03 (Medium): Driver offline timeout misalignment — if Order Service or dispatcher uses FoodieGo's coarse 30-min saga timer without an explicit DRIVER_OFFLINE_GRACE_MS = 120000 state guard, transient 45s drops either fail prematurely or stall indefinitely without buffered sync.

◦	Non-Risk NR-02: OrderStateMachine transition enforcement in a single domain boundary (OrderService / dispatch-matching-service) prevents invalid role jumps (QA-07) cleanly now that R1/R2/R9 are fixed.

### 2.3 Analysis 3 — Multi-City Expansion danang → hue (QA-04 / ASR-4)

•	Scenario: Operations onboards Hue (hue) in <= 1 day with 0 core code changes and 0 cross-city dispatch leaks.

•	v1 Design Evaluated: Config-driven cities.json partitioning (ADR-006) + Redis GEO key namespace geo:drivers:{cityId} (ADR-003).

•	Findings:

◦	Sensitivity Point S5: Partition key derivation (cityId enforced at ingestion, GEO key, and dispatcher filter) determines cross-city isolation.

◦	Sensitivity Point S6: Startup schema validation strictness on cities.json determines whether bad config fails fast safely vs. corrupting live dispatch.

◦	Trade-off Point T3: Config Flexibility vs. Runtime Safety — Externalizing surge caps, bounding boxes, and search radii in cities.json achieves <= 1 day onboarding (QA-04), but shifts correctness validation from compile-time code review to deployment-time schema checks.

◦	Trade-off Point T4: Single Shared Redis vs. Per-City Redis Instances — Key-prefix partitioning (geo:drivers:danang, geo:drivers:hue) keeps pilot infra lean (1 Redis instance), trading off complete physical failure-domain isolation between cities (mitigated by clean key partitioning so moving hue to its own Redis shard later requires only a connection string change in cities.json).

◦	Non-Risk NR-03: Geo query latency inside danang does not degrade when hue is added, because GEOSEARCH operates solely on geo:drivers:{cityId} (O(log N_city)).

◦	Non-Risk NR-04: Gateway isolation of chat-review-service (:3006) keeps ordering >= 99.9% available (QA-05) during :3006 crashes.

### 2.4 Full ATAM Risk & Non-Risk Register

| ID | Type | Severity | Description & Trigger | Linked ASRs | Resolution Status in v2 |
|---|---|---|---|---|---|
| RK-01 | Risk | High | Unbounded GPS ingress queue or slow WS client creates head-of-line lag, breaking p95 <= 2,000 ms map latency and delaying DriverMatched. | QA-06, QA-01 | Resolved in v2 (ADR-009): Supersedes ADR-002 with bounded latest-wins coalescing per driverId and strict isolated broker lanes. |
| RK-02 | Risk | High | Basic Redis SET NX lock (ADR-005) suffers ABA/stale-writer double-assignment after GC/partition pause, and lacks fast orphan lease reclaim on dispatcher crash. | QA-03, QA-08 | Resolved in v2 (ADR-008): Supersedes ADR-005 with monotonic fencingToken + conditional CAS (currentToken < incomingToken) + heartbeat & <= 10s Reclaim Sweeper. |
| RK-03 | Risk | Medium | 45s driver cellular blackout during PICKED_UP risks premature cancellation or lost GPS/status updates without explicit grace & client ring buffer. | QA-02 | Resolved in v2: Enforced DRIVER_OFFLINE_GRACE_MS = 120000 (120s >> 45s) + ordered client sequence buffer replaying <= 5s on reconnect. |
| RK-04 | Risk | Medium | Malformed cities.json entry (overlapping bounding boxes or invalid surge cap) during hue onboarding. | QA-04 | Mitigated in v2: Strict startup JSON schema & non-overlapping bounding-box validator in City Config Loader. |
| RK-05 | Risk | Medium | Single Redis / PostgreSQL instance in Docker Compose acts as shared blast radius (FoodieGo.docx Table 13). | QA-01, QA-04 | Accepted for Pilot / Documented: Production Deployment View specifies Redis Sentinel/Cluster & PostgreSQL standby + schema-per-service. |
| RK-06 | Risk | Low | Legacy FoodieGo v1 order-service still carries R7 cross-service FKs in shared PostgreSQL schema (FoodieGo.docx Sec. 8.2). | QA-04, Maintainability | Mitigated in v2: GoFood mobility services keep zero FKs into v1 tables; v1 FK removal scheduled in migration roadmap. |
| NR-01..04 | Non-Risks | Low | Redis GEO memory (< 1 MB), single-place OrderStateMachine guard, hue key isolation (geo:drivers:hue), and :3006 gateway isolation. | QA-01, QA-04, QA-05, QA-07 | Verified sound by design and analysis. |

## 3. Reconciliation of FoodieGo v1 Risks R1–R10 → GoFood v2 Fixes

In FoodieGo.docx Appendix A (Table 17), 10 baseline risks (R1–R10) were identified in FoodieGo v1.0. The status below describes the integrated FoodieGo code (branch feat/v2-update), checked by unit tests and by 112 API tests against the running Docker stack on 2026-12-08. R1–R6, R8 and R9 are fixed and tested, R7 is partly addressed, and R10 is design only:

| FoodieGo v1 ID | Severity | FoodieGo v1 Issue (FoodieGo.docx Appendix A) | GoFood v2 Resolution & Traceability |
|---|---|---|---|
| R1 | High | order-service moves orders to RESERVED, undefined in OrderStatus. | Fixed and tested: one seven-state machine (CREATED -> SEARCHING_DRIVER -> ASSIGNED -> PICKED_UP -> DELIVERED / CANCELLED / FAILED). RESERVED no longer exists. The order stays CREATED until stock, payment and restaurant acceptance are all in place. |
| R2 | High | Out-of-stock moves PENDING -> FAILED, forbidden by v1 state machine. | Fixed and tested: CREATED -> FAILED (on out-of-stock or PaymentFailed) is a valid transition, allowed to the system only, with compensation. |
| R3 | High | No service publishes PaymentRequested; /api/v1/payments missing route. | Fixed and tested: Order Service emits PaymentRequested after InventoryReserved; Payment Service (:3005) consumes it. GET /api/v1/payments/:orderId is served through the gateway, which checks that the caller may read the order. |
| R4 | High | processPaymentAuthorized called but not implemented. | Fixed and tested: Order Service handles PaymentAuthorized. Duplicate deliveries have no effect. |
| R5 | Medium | ReleaseInventoryCommand has no consumer; RefundPaymentCommand unregistered. | Fixed and tested: ReleaseInventoryCommand is consumed by Inventory Service (:3004) and RefundPaymentCommand by Payment Service (:3005). |
| R6 | Medium | Inventory emits InventoryReleased while order-service listens for InventoryExpired. | Fixed and tested: one event name, InventoryReleased, on both the producer (:3004) and the consumer (:3003) side. |
| R7 | Medium | Shared database with cross-service FKs violates ADR-0004 (database-per-service). | Partly addressed: chat-review-service keeps its tables in its own chat_review schema without cross-service foreign keys. The other services still share one schema with cross-service foreign keys; splitting it is design only. |
| R8 | Medium | Gateway does not verify JWT; CORS allows any origin; default secrets in Compose. | Fixed and tested (QA-07): the gateway verifies JWTs and allows only listed origins; webhook signatures are compared with crypto.timingSafeEqual; the gateway refuses to start in production with a default JWT secret. docker-compose.yml still supplies default passwords for development. |
| R9 | Medium | DeliveryService swallows errors from changeOrderStatus. | Fixed and tested: DeliveryService passes on errors from changeOrderStatus, and every status change is recorded in order_status_history. In the prototype, dispatcher background errors are counted in /metrics. |
| R10 | Low | No TLS, backups, alert rules, or Decree 13/2023 personal-data retention policy. | Design only (ADR-007 and Deployment View v2): TLS at the edge, pg_dump + WAL archiving, Prometheus alerts and the 30-day purge of trip breadcrumbs are specified but not running. |

## 4. Structured Peer Review Record

| Review Mode Note: Prior to external classroom exchange, the team conducted an internal Devil's-Advocate Architecture Review simulating an external evaluation team per SE 403 Step 11. The live classmate peer-review fields below remain explicitly editable for the M3 classroom session. |
|---|

•	Internal Devil's-Advocate Review Date: 2026-12-02 (Team cross-examination: Đức, Chinh, Huy)

•	External Peer Review Group: [Classmate Group Name / Date — To Be Filled in M3 Live Peer Session]

| # | Peer / Devil's-Advocate Review Question | Target ASR / Component | Team Finding & Architectural Action Taken |
|---|---|---|---|
| PR-1 | "What happens if dispatcher-1 experiences a 20-second GC pause after acquiring a Redis SET NX lock (ADR-005)? Doesn't dispatcher-2 steal the lock and cause a double-assignment?" | QA-03 (ADR-005 → ADR-008) | Accepted critique (RK-02). Replaced basic SET NX with monotonic fencingToken (INCR per order) + conditional CAS check (currentToken < token) on assignment write. Stale dispatcher-1 is deterministically rejected (409). |
| PR-2 | "At 1,000 GPS msg/s, if one slow customer browser or Redis spike backs up location-service, won't old coordinates queue up and make live map markers jump 10 seconds behind real time?" | QA-06 (ADR-002 → ADR-009) | Accepted critique (RK-01). Superseded ADR-002 with ADR-009: introduced bounded per-driver latest-wins coalescing in location-service and strict lane separation so LocationUpdated never blocks DriverMatched or OrderStatusChanged. |
| PR-3 | "If a driver enters the Hai Van / Han River tunnel for 45 seconds right after picking up food, does the server cancel the order?" | QA-02 (RK-03) | Clarified & Hardened. Set DRIVER_OFFLINE_GRACE_MS = 120000 (120s >> 45s) on PICKED_UP state and added ordered client-side reconnect buffering replaying within <= 5s. |
| PR-4 | "How do you prove Hue (hue) onboarding doesn't leak into Da Nang (danang) drivers?" | QA-04 (ADR-006) | Verified by Partitioning. All Redis GEO keys (geo:drivers:danang, geo:drivers:hue) and dispatch queries require cityId derived from validated cities.json bounding boxes; cross-city pickup/dropoff is rejected (400) and verified by M4 automated tests. |

## 5. Architecture v1 → v2 Evolution Summary

| Dimension | Architecture v1 (M2 Baseline) | Architecture v2 (M3 ATAM-Hardened) | Risk Reduced |
|---|---|---|---|
| Broker & GPS Ingestion | ADR-002: Dual-plane RabbitMQ + Redis PubSub without explicit backpressure/coalescing policy. | ADR-009 (Supersedes ADR-002): Isolated Mobility Plane (location-service latest-wins coalescing + bounded queues + prioritized control events DriverMatched / OrderStatusChanged) separated from Transactional RabbitMQ. | RK-01 (QA-06, QA-01) |
| Dispatcher Concurrency & Failover | ADR-005: Basic Redis SET NX lock with fixed TTL; passive expiry only. | ADR-008 (Supersedes ADR-005): Monotonic Redis fencingToken + conditional CAS assignment + Heartbeat + <= 10s Lease Reclaim Sweeper across dispatcher-1 (:4002) & dispatcher-2 (:4003). | RK-02 (QA-03, QA-08) |
| Offline Resilience | Coarse FoodieGo 30-min saga timeout without mobile dead-zone handling. | Explicit DRIVER_OFFLINE_GRACE_MS = 120000 on PICKED_UP + client ring-buffer replay (<= 5s sync on reconnect). | RK-03 (QA-02) |
| FoodieGo v1 Tech Debt | Appendix A R1–R10 open in v1 SAD (RESERVED, missing PaymentRequested, unconsumed compensations, swallowed delivery errors). | R1–R6, R8 and R9 fixed in state machine, contracts and gateway, with tests. R7 partly addressed (chat_review schema only). R10 design only (ADR-007). | R1–R10 |

# Section 5. Milestone 4: Dual-Mode Prototype & Real Measured QA Evidence

## 1. Dual-Mode Runtime Architecture & Environment Specifications

GoFood v2 extends FoodieGo v1's Node.js ES module convention (TC-01, TC-02) with a zero-external-npm-dependency Node.js v24 prototype that executes identically against either an in-process/native multi-process broker (STORE_MODE=native) or a containerized Redis 7 server (STORE_MODE=redis).

### 1.1 Measured Test Environment Specifications (Native Multi-Process Host)

| Parameter | Exact Measured Value (qa-verification-results.json) |
|---|---|
| Operating System | Windows_NT 10.0.19045 (x64) (win32) |
| CPU Model & Cores | 12th Gen Intel(R) Core(TM) i5-12450H (12 logical cores) |
| System Memory | 15.71 GB RAM |
| Runtime | Node.js v24.21.0 (ES Modules .mjs, zero third-party npm packages) |
| Execution Mode | native-multi-process (STORE_MODE=native over loopback 127.0.0.1 TCP/HTTP/SSE/WS) |
| Verification Timestamp | 2026-12-05T02:17:04.914Z |

### 1.2 Native Multi-Process Mode vs. Docker Compose Mode vs. Production Cluster

To satisfy SE 403 Step 13 (docker compose up) while also running genuine multi-process benchmarks on a Windows host without a local Docker daemon (ASM-10), src/shared/store-adapter.mjs abstracts all Geo-Index, fencing-token lock, CAS commit, lease queue, and Pub/Sub operations behind a single interface (createStoreAdapter()):

| Dimension | Native Multi-Process Mode (STORE_MODE=native) | Docker Compose Mode (STORE_MODE=redis) | Production Multi-Host Cluster (Deployment View v2) |
|---|---|---|---|
| State & Broker Backplane | broker-geo-store (:4000) — standalone OS process (src/broker-geo-store/server.mjs + engine.mjs) via HTTP keep-alive + SSE | redis:7-alpine (:6379) via pure-Node RESP2 TCP client (src/shared/redis-resp.mjs) + docker-compose.yml | Redis 7 Sentinel/Cluster (city-partitioned) + RabbitMQ 3 Quorum Queues + PostgreSQL 15 Primary/Replica |
| Service Processes | 10 separate OS processes (:3000, :3003–:3006, :4000–:4004) + simulator | 11 containers (redis, api-gateway, order, inventory, payment, chat-review, location-service, dispatcher-1, dispatcher-2, realtime-gateway, driver-simulator); checked with docker compose config, not yet run on this host | Auto-scaled Kubernetes/VM replicas per city behind TLS edge load balancer |
| What Loopback Faithfully Exercises | Real OS IPC over TCP sockets, concurrent HTTP bursts, RFC-6455 binary WS frames, SIGKILL crash & lease reclaim, monotonic fencing CAS, 45s real offline sleep, city config hot-reload | Container DNS networking, Redis AOF persistence (--appendonly yes), RESP2 socket framing, docker stop dispatcher failover | Identical application protocols, state machine guards, fencing-token CAS, and coalescing logic |
| What Loopback Eliminates (Honest Gap) | Zero WAN/cross-AZ RTT (~1–5 ms in production), no TLS handshake CPU cost, no multi-node Redis replication lag, and all 10 processes share one 12-thread laptop CPU | Single-host bridge network RTT; single Redis instance rather than multi-AZ Sentinel | Cross-AZ network jitter, mobile 4G/LTE packet loss, TLS termination, and horizontal Redis/DB disk IOPS limits |

| Why this distinction matters for defense: Loopback latency (p95 = 58 ms E2E WS map latency, p95 = 1,482 ms peak matching) leaves > 1,900 ms of headroom below the 2,000 ms map SLA and > 8,500 ms below the 10,000 ms matching SLA—more than enough margin to absorb typical 5–50 ms intra-region Vietnamese cloud/mobile RTT in production. |
|---|

## 2. Reproduction Commands

All commands execute from the repository root gofood-se403-v2fix/. If FoodieGo is running on the same machine, set GOFOOD_PORT_OFFSET=100 first. This moves ports :3000–:3006 to :3100–:3106 for run-native.mjs; the map stays at :4004:

### 2.1 Run Automated Unit & Integration Tests (51/51 Pass)

| cd gofood-se403-v2fix node --test src/tests/*.test.mjs |
|---|

### 2.2 Run Full Automated QA Verification Suite (Exp 1–5)

Spawns all 10 OS processes (:3000, :3003–:3006, :4000–:4004), runs all 5 experiments (including a real 45-second PICKED_UP cellular outage window and a real SIGKILL crash of dispatcher-1), restores cities.json, and writes qa-verification-results.json:

| cd gofood-se403-v2fix node src/simulator/verify-qa.mjs |
|---|

### 2.3 Run Live Interactive Map Demo (600 Drivers in Da Nang)

| cd gofood-se403-v2fix node src/run-native.mjs # Open http://localhost:4004 in your browser (WebSocket /ws + Leaflet/Canvas HUD) |
|---|

### 2.4 Run Docker Compose Mode (with redis:7-alpine)

| cd gofood-se403-v2fix docker compose up --build # Open http://localhost:4004 in your browser # Test QA-08 failover in Docker Mode: docker stop gofood-dispatcher-1 |
|---|

### 2.5 Regenerate Verification Charts

| cd gofood-se403-v2fix python scripts/render_diagrams.py --charts |
|---|

## 3. Code-to-Container/Component Mapping (src/ Inventory for Defense Q&A)

Every service and module in src/ (plus Docker infrastructure) maps directly to the C4 Container/Component views (c4-l2-container-v2.png, c4-l3-dispatch-component.png) and enforces specific tactics/ADRs:

| Source File | Container / Component | Tactic / ADR Implemented | What Fails If Deleted or Disabled? |
|---|---|---|---|
| src/run-native.mjs | Native Multi-Process Orchestrator (:4000–:4004) | Dual-Mode Prototype Harness (ASM-10) | Local interactive demo (http://localhost:4004) with 600 simulated Da Nang drivers will not launch natively on Windows. |
| src/broker-geo-store/server.mjs | broker-geo-store HTTP+SSE Container (:4000, Native Mode) | Dual-Mode Broker & Geo Store (ADR-003, ADR-008, ADR-009) | Native Mode loses its shared Geo-Index, fencing lock endpoint, durable lease queue, and SSE Pub/Sub bus across processes (Exp 1–5 fail). |
| src/broker-geo-store/engine.mjs | Geo-Index, Lock Manager, CAS Order Store & Lease Queue (createBrokerGeoEngine) | City Partitioned GEO (ADR-003), Monotonic Fencing Lock + CAS (ADR-008), Visibility Lease Reclaim | Deleting acquireFencingLock / commitOrderState token checks allows stale writers to double-assign (QA-03 fails); deleting reclaimExpiredLeases orphans orders on SIGKILL (QA-08 fails). |
| src/config/cities.json | Externalized City Partition Config (danang, hue) | Parameterize / Config-Driven Multi-City (ADR-006, QA-04) | Both danang and hue lose bounding boxes, base fares, surge thresholds (1.5), and search radii ([2, 5, 8] km); all orders/pings fail validation. |
| src/config/city-loader.mjs | City Config Loader Component (CityConfigManager) | Config Hot-Reload & Boundary Guard (ADR-006, QA-04) | Services cannot hot-reload hue without restarts (reloadIfChanged()) and cannot reject out-of-bounds/cross-city coordinates (isPointInCity). |
| src/location-service/server.mjs | location-service Container (:4001) | Latest-Wins Coalescing (lastTimestampByDriver, ADR-009) + City Boundary Guard | Stale out-of-order GPS pings flood Redis GEO & WebSockets (QA-06 latency spikes under burst) and invalid/disabled city pings enter the Geo-Index (QA-04). |
| src/dispatch-matching-service/server.mjs | dispatch-matching-service (dispatcher-1 :4002, dispatcher-2 :4003) — Worker, Surge Calc, Geo-Search, Reclaim & Timeout Sweepers | Expanding Search (2→5→8 km), Surge (>1.5), Fencing Lock + Reclaim Sweeper (ADR-008), 120s Offline Grace (QA-01..03, QA-08) | Removing lockTtlMs (< leaseMs) stalls failover; removing reclaimTimer breaks QA-08 (<= 10s recovery); removing timeoutTimer + isOrderTimedOut breaks QA-02 grace enforcement. |
| src/realtime-gateway/server.mjs | realtime-gateway Container (:4004) | WebSocket + Pub/Sub Backplane (ADR-004) + City Room Filtering | Live customer/ops maps receive zero real-time LocationUpdated, DriverMatched, OrderStatusChanged, or SurgeUpdated pushes (QA-06 fails). |
| src/realtime-gateway/public/index.html | Live Operations Leaflet + Canvas Fallback Map UI | Open-Source Map Visualization + Offline Fallback (BC-01, ASM-07) | Browser map at http://localhost:4004 returns 404/empty page; live visual telemetry HUD (p95, surge, active drivers) is unavailable. |
| src/api-gateway/server.mjs | API Gateway (:3000) | JWT Check, Role Check, CORS Allowlist, Chat Circuit Breaker (QA-05, QA-07, fixes R8) | Requests without a valid login reach the services, and a chat outage is no longer answered quickly with 503. |
| src/order-service/server.mjs | Order Service (:3003) | Payment Saga, Idempotency-Key (R1–R4) | Orders never leave CREATED; stock and payment results are not processed. |
| src/inventory-service/server.mjs | Inventory Service (:3004) | Reserve and Release (R5, R6) | No stock is reserved, and cancelled orders do not return stock. |
| src/payment-service/server.mjs | Payment Service (:3005) | Mock Provider, Signed Webhook, Refund (R3–R5, QA-07) | Payments are never authorized or refunded; forged notices are no longer rejected. |
| src/chat-review-service/server.mjs | chat-review-service (:3006) | Bulkhead Isolation (QA-05) | Chat and reviews stop; ordering continues (Exp 5). |
| src/shared/state-machine.mjs | State Machine Engine (ORDER_STATES, assertTransition, isOrderTimedOut) | Role-Guarded Deterministic FSM (QA-07, QA-02, fixes FoodieGo R1, R2, R9) | Unauthorized CUSTOMER calls can force ASSIGNED/DELIVERED (QA-07 fails), invalid state jumps succeed (409 lost), and 45s driver drops cancel PICKED_UP trips (QA-02 fails). |
| src/shared/store-adapter.mjs | Dual-Mode Store Adapter (createStoreAdapter) | Adapter Pattern (native HTTP+SSE vs redis RESP2) | Services lock onto a single backend; switching between Windows Native Mode and Docker Compose redis:7-alpine breaks (TC-02, ASM-10). |
| src/shared/redis-resp.mjs | Pure-Node RESP2 TCP Client (RedisRespClient, RespParser) | Zero-Dependency Redis Protocol Driver (TC-01) | STORE_MODE=redis in docker-compose.yml fails to talk to redis:7-alpine :6379. |
| src/shared/ws-frame.mjs | RFC-6455 Frame Codec (encodeWsFrame, WsFrameDecoder) | Full-Duplex WebSocket Protocol (ADR-004) | WebSocket handshakes and extended payloads (>=126B, >65535B) corrupt or fail framing. |
| src/shared/ws-server.mjs | Pure-Node WebSocket Server (createWsServer) | Broadcast & Abrupt Disconnect Isolation (ADR-004) | Abrupt browser/client socket drops throw uncaught stream errors or crash realtime-gateway during QA-06 bursts. |
| src/shared/ws-client.mjs | Pure-Node WebSocket Client (connectWsClient) | E2E Verification Telemetry Client (QA-06) | verify-qa.mjs and ws-server.test.mjs cannot measure real client-side E2E WebSocket latency. |
| src/shared/http-utils.mjs | HTTP Keep-Alive Client, Haversine Math & Percentile Stats (haversineKm, computeLatencyStats) | Shared Geo Distance & Accurate p50/p95/p99 Telemetry | Geo-search distance calculations and percentile telemetry computation break across engine.mjs and verify-qa.mjs. |
| src/shared/jwt.mjs, webhook-signature.mjs, secret.mjs, internal-auth.mjs | Security Helpers | HMAC Signatures, timingSafeEqual, Replay Check, Production Secret Guard (QA-07) | Forged tokens and replayed payment notices are accepted. |
| src/shared/queue-consumer.mjs, order-transition.mjs, service-boot.mjs | Messaging and Start-up Helpers | Retry, Duplicate Filter, Shared Transition Call, GOFOOD_PORT_OFFSET | Duplicate messages are processed twice, and the prototype cannot run next to FoodieGo. |
| src/simulator/driver-simulator.mjs | Driver Fleet Load Generator (createDriverFleet, startDriverSimulationLoop) | Continuous & Burst GPS Workload (QA-06, QA-04) | Interactive demo and QA verification have no bounded Da Nang / Hue driver fleets streaming pings. |
| src/simulator/verify-qa.mjs | Automated M4 QA Harness (Exp 1–5) | Empirical ASR Verification (Step 14) | Automated generation of genuine qa-verification-results.json fails. |
| src/simulator/demo-order-flow.mjs, test-scenarios.mjs, toggle-service.mjs | Demo and Manual Test Scripts | Scripted Order Flow, Service On/Off Switch | The scripted demo and manual failure tests have to be done by hand. |
| src/tests/city-isolation.test.mjs | Unit Test: City Config & Geo Isolation | QA-04, ADR-006 | Regression in danang/hue boundary checks or hot-reload goes undetected. |
| src/tests/state-machine.test.mjs | Unit Test: FSM, RBAC & 120s Offline Grace | QA-02, QA-07, R1/R2 | Regression in 403 FORBIDDEN_ROLE, 409 INVALID_TRANSITION, or DRIVER_OFFLINE_GRACE_MS = 120000 goes undetected. |
| src/tests/store-and-lock.test.mjs | Unit Test: Geo-Search, Fencing Tokens & Lease Reclaim | QA-03, QA-08, ADR-008 | Regression in monotonic fencing token rejection (409 STALE_FENCING_TOKEN) or expired lease reclaim goes undetected. |
| src/tests/ws-server.test.mjs | Unit Test: RFC-6455 Framing & Abrupt Client Disconnect | QA-06, ADR-004 | Regression in <126B, 126..65535B, >65535B WS frames or dead-socket broadcast safety goes undetected. |
| Nine more files in src/tests/ | Unit and Integration Tests | Payment flow, gateway, JWT, webhook signature, queue, inventory, transitions, dispatcher metrics, drivers on land | Regressions in R1–R6, R8, R9, QA-05 or QA-07 go undetected. |
| Dockerfile & docker-compose.yml | Container Build & 11-Service Compose Stack (redis:7-alpine :6379) | Single-Command Container Deployment (Step 13) | docker compose up --build cannot build or orchestrate GoFood v2 with Redis 7. |

## 4. Unit & Component Test Verification (51/51 Passed)

Executed via node --test src/tests/*.test.mjs on Node.js v24.21.0 (2026-12-08, 4.2 s):

| Test Suite | Test Case | Result | ASR / Defect Verified |
|---|---|---|---|
| city-isolation.test.mjs | Da Nang and Hue isolation, hot reload | 1/1 PASS | QA-04, ADR-006 |
| state-machine.test.mjs | Seven states, role guards, invalid jumps, 120s offline grace | 5/5 PASS | QA-02, QA-07, R1, R2 |
| store-and-lock.test.mjs | Nearest-driver search, fencing tokens, lease reclaim | 3/3 PASS | QA-01, QA-03, QA-08, ADR-008 |
| ws-server.test.mjs | RFC-6455 handshake and frames, dropped clients | 3/3 PASS | QA-06, ADR-004 |
| topic-queue.test.mjs | Redelivery, retry, duplicate filter | 3/3 PASS | R5, R9 |
| order-transition.test.mjs | System-only CREATED -> FAILED; port handling | 2/2 PASS | R2 |
| inventory-payment.test.mjs | Reserve, release, authorize, decline, refund, replay | 4/4 PASS | R3, R5, R6 |
| payment-saga.test.mjs | Success, declined card, no stock, cancel with refund, late authorization, forged webhook | 10/10 PASS | R1–R6, QA-07 |
| jwt.test.mjs | Round trip, tampered, alg none, expired | 4/4 PASS | R8, QA-07 |
| webhook-signature.test.mjs | Valid, missing, altered, stale, replayed | 5/5 PASS | R8, QA-07 |
| gateway.test.mjs | Login and role checks, CORS, chat rules, ordering while chat is down | 8/8 PASS | R8, QA-05, QA-07 |
| dispatcher-metrics.test.mjs | Background errors counted in /metrics | 1/1 PASS | R9 |
| driver-land.test.mjs | Simulated drivers spawn and move on land | 2/2 PASS | Demo data |
| Total | 51 tests across 13 files | 51/51 PASS (0 failed, 0 skipped) | — |

## 5. Genuine M4 QA Verification Experiments (Exp 1–5)

All five experiments below were executed by verify-qa.mjs on the prototype, across 10 live OS processes (api-gateway :3000, order :3003, inventory :3004, payment :3005, chat-review :3006, broker-geo-store :4000, location-service :4001, dispatcher-1 :4002, dispatcher-2 :4003, realtime-gateway :4004). Every value below matches qa-verification-results.json verbatim.

### 5.1 Experiment 1 — High-Frequency GPS Streaming & E2E WebSocket Map Latency (QA-06)

•	Setup: Connected an RFC-6455 WebSocket client (ws://127.0.0.1:4004/ws?cityId=danang), warmed up with 600 streaming drivers (2 waves = 1,200 pings), then executed a 3,000-driver burst over 2 waves (6,000 valid pings) while injecting 300 intentional stale out-of-order pings (timestampMs = waveNow - 50000) to exercise Latest-Wins Coalescing (ADR-009).

| Metric | Target (QA-06 / ASR-5) | Measured Value | Verdict |
|---|---|---|---|
| Warm-Up Stream / Burst Fleet | >= 500 demo / 3,000 peak drivers | 600 stream / 3,000 burst drivers | PASS |
| Burst Valid Pings / Duration | Sustained >= 1,000 msg/s | 6,000 valid pings in 93 ms | PASS |
| Ingestion Throughput | >= 1,000 msg/s | 64,516 msg/s during the burst | PASS |
| Total Valid Pings Ingested | All valid pings accepted | 7,200 (1,200 warm-up + 6,000 burst) | PASS |
| Stale Pings Coalesced (ADR-009) | Drop stale out-of-order pings | 300 coalesced | PASS |
| E2E WebSocket Events Measured | End-to-end client delivery | 6,473 WS events received | PASS |
| E2E WS Latency (min / p50 / avg) | Low median latency | 9 ms / 29 ms / 31.09 ms | PASS |
| E2E WS Latency (p95 SLA) | <= 2,000 ms | 58 ms | PASS |
| E2E WS Latency (p99 / max) | Bounded tail latency | 60 ms / 61 ms | PASS |

### 5.2 Experiment 2 — 800-Order Compressed Peak Burst, Dynamic Surge & Role Guard (QA-01 & QA-07)

•	Setup: Kept 250 AVAILABLE drivers in Da Nang and submitted 800 concurrent orders (mixed FOOD_DELIVERY and RIDE) across dispatcher-1 (:4002) and dispatcher-2 (:4003) via 24 concurrent client workers, cycling deliveries rapidly through ASSIGNED -> PICKED_UP -> DELIVERED. Followed by QA-07 security checks testing an unauthorized CUSTOMER transition (SEARCHING_DRIVER -> ASSIGNED) and a forged post-delivery transition.

| Metric | Target (QA-01 & QA-07) | Measured Value | Verdict |
|---|---|---|---|
| Orders Submitted / Delivered / Failed | 800 orders (error < 1%) | 800 submitted / 800 delivered / 0 failed | PASS |
| Completion / Error Rate | Error < 1% | 100% completion / 0% error | PASS |
| Total Burst Wall-Clock Duration | Compressed 5-min lunch burst | 2,004 ms | PASS |
| Matching Latency (min / p50 / avg) | Sub-10s matching | 53 ms / 979 ms / 927.98 ms | PASS |
| Matching Latency (p95 SLA) | <= 10,000 ms | 1,482 ms | PASS |
| Matching Latency (p99 / max) | Bounded tail | 1,524 ms / 1,542 ms | PASS |
| Dynamic Surge Pricing (QA-01) | > 1.0x when demand/supply > 1.5 | 432 surge-triggered orders (1.0x min to 2.25x max) | PASS |
| Unauthorized Role Guard (QA-07) | 100% rejected (401/403) | CUSTOMER (SEARCHING_DRIVER -> ASSIGNED) → 403 FORBIDDEN_ROLE | PASS |
| Forged Post-Delivery Transition (QA-07) | Rejected (409 / 403) | CUSTOMER post-delivery cancel → 409 (rejected: true) | PASS |
| Forged, Stale or Replayed Payment Webhooks (QA-07) | 100% rejected, 0 changes | 100/100 rejected (80 × 401, 20 × 409), 0 changes | PASS |
| Missing, Forged or Wrong-Role JWT (QA-07) | 100% rejected, 0 changes | 200/200 rejected (401 / 403 / 404), 0 changes | PASS |

### 5.3 Experiment 3 — Concurrent Dispatcher Lock Race & Hard-Kill (SIGKILL) Failover (QA-03 & QA-08)

•	Setup:

◦	Exp 3a (QA-03): Executed 100 simultaneous /dispatch/match-direct race attempts where dispatcher-1 and dispatcher-2 raced to match the exact same SEARCHING_DRIVER order at the same millisecond.

◦	Exp 3b (QA-08): Enqueued 60 orders (16 with simulateProcessingMs = 400 to guarantee active in-flight leases), waited 120 ms, and issued a real OS SIGKILL to dispatcher-1 (:4002), verifying that dispatcher-2 (:4003) reclaimed expired leases and completed all 60 assignments within <= 10s.

| Metric | Target (QA-03 & QA-08) | Measured Value | Verdict |
|---|---|---|---|
| Concurrent Race Trials (Exp 3a) | 100 concurrent dual-dispatcher races | 100 races (100 won, 100 rejected 409) | PASS |
| Race Double-Assignments (QA-03) | doubleAssigned = 0 | 0 | PASS |
| Failover Burst Orders (Exp 3b) | 60 orders (SIGKILL dispatcher-1) | 60 submitted / 60 assigned | PASS |
| Lost / Double-Assigned on SIGKILL | 0 lost / 0 double-assigned | 0 lost / 0 double-assigned | PASS |
| Reclaimed Leases / Sweeps | Surviving dispatcher reclaims leases | 6 reclaimed leases (dispatcher-2 sweeps: 6) | PASS |
| Failover Recovery Time (QA-08) | <= 10,000 ms | 2,355 ms (~2.36s) | PASS |

### 5.4 Experiment 4 — Real 45-Second Cellular Drop & Zero-Code Hue City Onboarding (QA-02 & QA-04)

•	Setup:

◦	Exp 4a (QA-02): Transitioned order ord-734cb616 to PICKED_UP, held the driver completely silent for 45 real wall-clock seconds (45,010 ms) with zero heartbeats, verified state preservation, then reconnected and flushed 15 buffered GPS points alongside the DELIVERED transition.

◦	Exp 4b (QA-04): Attempted an order for hue while enabled: false (verifying 400), flipped "enabled": true in cities.json with 0 core code edits, called /admin/reload-cities, spawned 50 Hue drivers, and dispatched 50 Hue orders.

| Metric | Target (QA-02 & QA-04) | Measured Value | Verdict |
|---|---|---|---|
| Real Offline Hold Duration (ord-734cb616) | >= 45,000 ms inside 120,000 ms grace | 45,010 ms (DRIVER_OFFLINE_GRACE_MS = 120,000 ms) | PASS |
| State After 45s Offline / Premature Cancels | PICKED_UP / 0 cancellations | PICKED_UP / 0 premature cancellations | PASS |
| Buffered Sync Time & Final State | <= 5,000 ms / DELIVERED | 15 locations flushed in 6 ms → DELIVERED | PASS |
| Pre-Config hue Order Rejection | Rejected when disabled | HTTP 400 (CITY_DISABLED_OR_UNKNOWN) | PASS |
| Core Code Edits for hue Onboarding | 0 core code changes | 0 core code edits (cities.json only) | PASS |
| Hue Orders Matched & Cross-City Leaks | 50/50 matched, 0 cross-city leaks | 50 drivers, 50/50 orders matched, 0 cross-city leaks | PASS |

### 5.5 Experiment 5 — Chat Service Crash During Ordering (QA-05)

•	Setup: Submitted 1,000 orders through the API gateway, 20 at a time, and killed chat-review-service (:3006) at order 500 while a probe kept calling the chat API.

| Metric | Target (QA-05) | Measured Value | Verdict |
|---|---|---|---|
| Orders Accepted and Sent to Driver Search | >= 99.9% | 1,000 / 1,000 (100%) | PASS |
| Chat Outage Window | Chat down during the burst | 3,012 ms, starting at order 500 | PASS |
| Chat Calls During Outage | Degraded answer, no hang | 98/98 answered 503, p95 4.58 ms | PASS |
| Order Creation Latency (p50 / p95 / max) | No stall | 9.35 ms / 19.5 ms / 40.72 ms | PASS |

## 6. M4 Verification Summary

•	Is every measured metric genuine? Yes — allPassed: true in qa-verification-results.json was produced by an actual 50+ second end-to-end run of verify-qa.mjs (including a real 45s sleep and SIGKILL) plus 51/51 unit tests via node --test src/tests/*.test.mjs.

•	Could a single component deletion break an ASR? Yes — Section 3 documents the exact failure mode for every file in src/ to support Bloom's Analyze oral defense questions.

## Verbatim Telemetry Snapshot (qa-verification-results.json)

Schema 1.1.0 | Overall allPassed: True | Host: Windows_NT 10.0.19045 (x64), 12th Gen Intel(R) Core(TM) i5-12450H (12 cores), 15.71 GB RAM, Node.js v24.21.0, Mode: native-multi-process, Timestamp: 2026-12-05T02:17:04.914Z.

| Experiment | Scenarios | Key Measured JSON Fields (Verbatim) | SLA Threshold | Status |
|---|---|---|---|---|
| Exp 1: GPS Streaming | QA-06 | streamDrivers=600, burstDrivers=3000, pings=6000 in 93 ms, throughput=64,516.13 msg/s, coalesced=300, wsEvents=6,473, e2eWsLatencyMs=min:9 p50:29 p95:58 p99:60 max:61 avg:31.09 | ≥ 1,000 msg/s; p95 ≤ 2,000 ms | PASS |
| Exp 2: Peak Burst & Security | QA-01, QA-07 | submitted=800, delivered=800, failed=0, completion=100%, burstDuration=2004 ms, matchingLatencyMs=min:53 p50:979 p95:1482 p99:1524 max:1542 avg:927.98, surgeTriggered=432 (1x–2.25x), guard=403 FORBIDDEN_ROLE, forged=409, webhook=100/100 rejected, jwt=200/200 rejected, mutations=0 | p95 ≤ 10,000 ms; err < 1%; 403/409 reject | PASS |
| Exp 3: Race & SIGKILL Failover | QA-03, QA-08 | races=100, wins=100, 409s=100, raceDoubleAssigned=0; failoverBurst=60, assigned=60, lost=0, doubleAssigned=0, reclaimedLeases=6, sweeps=6, failoverRecoveryMs=2355 ms | doubleAssigned=0; lostOrders=0; ≤ 10,000 ms | PASS |
| Exp 4: 45s Offline & Hue Config | QA-02, QA-04 | order=ord-734cb616, hold=45010 ms (grace 120000 ms), stateAfter45s=PICKED_UP, prematureCancels=0, flushed=15 in 6 ms → DELIVERED; hue preConfig=400, codeEdits=0, hueDrivers=50, matched=50/50, leaks=0 | cancels=0; sync ≤ 5,000 ms; leaks=0 | PASS |
| Exp 5: Chat Crash | QA-05 | orders=1000, accepted=1000, reachedSearchingDriver=1000, success=100%, chatKilledAtOrder=500, outage=3012 ms, probes=98, 503s=98, chatP95=4.58 ms | success ≥ 99.9% | PASS |

Figure 9: M4 Experiment 1 Measured Telemetry: 3,000-Driver Burst Throughput (64,516 msg/s vs. 1,000 msg/s SLA) & E2E WebSocket Latency Distribution (p95 = 58 ms vs. 2,000 ms SLA).

Figure 10: M4 Experiments 2 & 3 Measured Telemetry: 800-Order Peak Matching Latency (p95 = 1,482 ms vs. 10,000 ms SLA) & SIGKILL Dispatcher Failover Recovery (2,355 ms vs. 10,000 ms SLA).

# Section 6. Milestone 5: Lessons Learned, Engineering Postmortem & Presentation Plan

## 1. Lessons Learned & "If We Started Over" Reflection

### 1.1 Honest Trade-Offs of Extending FoodieGo.docx vs. Starting Greenfield

| Dimension | What Extending FoodieGo v1 Gave Us | Honest Pain Points & Friction We Encountered |
|---|---|---|
| Baseline Reuse | Reused 6 proven transactional containers (API Gateway :3000, Identity :3001, Restaurant :3002, Order :3003, Inventory :3004, Payment :3005), RabbitMQ 3, Redis 7, PostgreSQL 15, and the Outbox/Inbox pattern (FoodieGo.docx Fig. 12). | Inherited 10 unresolved v1 risks (R1–R10), including undefined RESERVED state (R1), forbidden PENDING -> FAILED transition (R2), missing PaymentRequested wiring (R3), and cross-service SQL foreign keys (R7). |
| Documentation & Consistency | Preserving FoodieGo's container ports, arrow colors, and naming conventions kept our 39-page v1 SAD and v2 supplement coherent as one system. | Every new v2 diagram and state transition had to be reconciled explicitly against v1 (R1–R10 table in docs/03), requiring stricter cross-document auditing than a greenfield project. |
| Infrastructure Discipline | Because Redis 7 was already in FoodieGo.docx Table 7 (TC-04), we avoided adding Apache Kafka or PostGIS, keeping our 3-person team's operational surface realistic. | Reusing FoodieGo's single PostgreSQL instance (R7) meant GoFood v2 had to strictly forbid new SQL foreign keys into v1 tables and isolate hot GPS traffic completely into Redis GEO (ADR-003, ADR-007). |

### 1.2 Real Engineering Bug Caught During M4 SIGKILL Testing (lockTtlMs > leaseMs)

•	What Happened: While implementing QA-08 (Exp 3b hard-kill of dispatcher-1 :4002 mid-burst), our initial prototype used a 5,000 ms distributed lock TTL alongside a 2,000 ms queue visibility lease (LEASE_MS=2000). When dispatcher-1 was killed with SIGKILL while holding lock:order:{orderId}, the queue lease expired in 2,000 ms and dispatcher-2 (:4003) reclaimed the order from the queue—but dispatcher-2 was blocked by ORDER_LOCK_CONTENTION until the 5,000 ms lock TTL also expired, pushing recovery close to the 10s SLA under retries.

•	How We Fixed It: In src/dispatch-matching-service/server.mjs, we enforced the invariant lockTtlMs < leaseMs:

| const lockTtlMs = Math.max(1000, Math.min(leaseMs - 200, 1800)); |
|---|

Because lockTtlMs (1,800 ms) always expires before leaseMs (2,000 ms), any reclaimed order is immediately lockable by dispatcher-2 with a higher fencingToken, with 2,355 ms recovery in the latest run (0 lost, 0 double-assigned).

### 1.3 "If We Started Over" — Three Concrete Architectural Improvements

1.	Enforce lockTtlMs < leaseMs and Fencing Tokens from Day 1 (ADR-008 in M2): We initially drafted ADR-005 with basic SET NX locks and only discovered the ABA stale-writer + slow-reclaim problem during M3 ATAM (RK-02). Starting directly with monotonic fencing tokens and lease heartbeats saves an entire redesign cycle.

2.	Design the Dual-Mode StoreAdapter Boundary Before Writing Services: Defining src/shared/store-adapter.mjs upfront made switching between Native Multi-Process Mode (broker-geo-store :4000) and Docker Compose Mode (redis:7-alpine :6379) seamless; in a second iteration, we would formalize that adapter contract as an OpenAPI/AsyncAPI spec before implementing any service.

3.	Partition FoodieGo's Shared PostgreSQL Database into Schemas Early (R7): While GoFood v2 services reference v1 entities strictly by UUID, migrating FoodieGo v1's existing cross-service FKs to schema-per-service (identity, restaurant, order, inventory, payment) from M1 would eliminate legacy schema coupling completely.

## 2. M5 Defense Presentation Structure & Speaker Split (20 Minutes / 24 Slides + Appendix)

| Segment | Slides | Speaker | Duration | Core Focus |
|---|---|---|---|---|
| Part I: Context & Drivers | Slides 1–9 | Nguyễn Văn Chinh | 0:00 – 4:30 (4.5 min) | Extending FoodieGo v1, Business Goals, Constraints (LC-01 Decree 13), Utility Tree & QA-01..08 |
| Part II: Architecture v1 → v2 & ADRs | Slides 10–19 | Nguyễn Tấn Đức | 4:30 – 12:30 (8.0 min) | Hybrid Style, C4 L1/L2/L3, Deployment, State Machine, Sequence Views, ATAM RK-01..03, ADR-008 & ADR-009 |
| Part III: Prototype, Live Demo & Lessons | Slides 20–23 | Nguyễn Thế Huy | 12:30 – 20:00 (7.5 min) | FoodieGo four-role demo (node tests/e2e/demo.mjs), live map (node src/run-native.mjs, http://localhost:4004), Exp 1–5 telemetry, 51/51 unit tests, Lessons & AI Log |

# Appendix A. Mandatory 3-Member AI Usage Log (18 Entries)

Team:

•	Nguyễn Tấn Đức — Lead Architect & Prototype Lead (6 entries)

•	Nguyễn Văn Chinh — Requirements Owner & Documentation Owner (6 entries)

•	Nguyễn Thế Huy — QA/Test Lead & Prototype Co-Lead (6 entries)

Governance Rule (SE 403 "3-Question Rule"): AI is an assistant, never the author. Every row below records what was Kept, what was Modified or Rejected, and Why based on: (1) which QA scenario/requirement it serves, (2) what alternative was rejected, and (3) what fails if removed. Zero fabricated metrics or unreviewed AI outputs were admitted.

| Date | Member | Tool | Purpose / Prompt Summary | AI Output Summary | Kept / Modified / Rejected & Why |
|---|---|---|---|---|---|
| 2026-11-26 | Nguyễn Văn Chinh | ChatGPT | Summarize Topic 3 GoFood problem context and propose 10 architect-level clarification questions bridging FoodieGo.docx v1.0 (Sec. 1.2, Table 10) to GoFood v2. | Suggested 10 broad questions covering payments, menus, GPS cadence, offline timeouts, multi-city rollout, and push notifications. | Kept 6 questions on GPS cadence, 45s offline grace, surge threshold, and Hue partitioning (ASM-03, ASM-05, ASM-06, ASM-08); Modified wording to tie directly to FoodieGo.docx baseline containers (:3000–:3005); Rejected 4 generic menu/auth questions already resolved in FoodieGo.docx Sec. 4–5 so assumptions stayed strictly focused on GoFood v2 deltas. |
| 2026-11-26 | Nguyễn Tấn Đức | Claude | Propose SE 403 Git repository layout separating baseline FoodieGo docs, ADRs, C4 Mermaid diagrams, and dual-mode prototype code. | Proposed a nested monorepo with separate packages/ workspaces, TypeScript build steps, and Terraform manifests. | Kept top-level docs/, adr/, diagrams/, src/, ai-log.md layout per SE 403 Step 1; Rejected TypeScript compilation and Terraform scaffolding because our 3-person team needed zero-dependency ES Modules (.mjs) runnable directly on Windows Node.js v24.13.0 (TC-01, TC-02). |
| 2026-11-26 | Nguyễn Thế Huy | ChatGPT | Review FoodieGo v1.0 Sec. 11.4 and draft M0 quality-gate rules to prevent fabricated benchmark metrics in M4. | Recommended generic load-testing checklist mentioning JMeter, k6, and simulated response times for documentation. | Kept environment-logging and pass/fail gate structure; Rejected JMeter/k6 defaults and any estimated latency placeholders because neither k6 nor Docker was installed locally (ASM-10) and SE 403 forbids estimated numbers—mandating a pure-Node harness (verify-qa.mjs) recording genuine JSON telemetry. |
| 2026-11-27 | Nguyễn Văn Chinh | Claude | Audit BG-01..05, 7 Stakeholders, and UC-01..10 for missing exception flows and Vietnam Decree 13/2023/ND-CP compliance impacts. | Generated 5 business goals and 10 use cases; initially proposed storing full 24h raw GPS trajectories in PostgreSQL for CSKH dispute resolution. | Kept the 7 stakeholder conflict pairs and exception flows (E1.1–E10.2); Rejected raw PostgreSQL GPS storage (17.28 GB/day I/O saturation + Decree 13 violation) and Modified UC-07/ADR-007 to keep only latest coordinates in Redis GEO (< 1 MB) plus 15–30s sampled active-trip breadcrumbs purged after 30 days. |
| 2026-11-27 | Nguyễn Thế Huy | ChatGPT | Critique our initial draft of 8 Quality Attribute Scenarios (QA-01..08) to flag vague or untestable Response Measures. | Flagged qualitative phrases like "fast matching", "minimal lag", and "smooth city expansion" across 5 of the 8 drafts and suggested numeric ranges. | Kept the critique of ambiguous adjectives; Modified all 8 scenarios to bind explicit numeric measures with documented origins (p95 <= 10s for 800 orders/5m, p95 <= 2,000 ms at 1,000 GPS/s, double_assigned = 0, <= 10s failover, <= 1 day Hue onboarding with 0 leaks); Rejected AI's arbitrary 99.999% availability target in favor of Topic 3's >= 99.9% (QA-05). |
| 2026-11-27 | Nguyễn Tấn Đức | Claude | Compare architectural styles (Modular Monolith, Kafka Microservices Rewrite, Hybrid Event-Driven Microservices) and broker options (ADR-001, ADR-002). | Recommended rewriting FoodieGo v1 from scratch around Apache Kafka + KRaft + Schema Registry for all order and GPS events. | Rejected the full Kafka rewrite because it breaks FoodieGo.docx continuity and exceeds a 3-person, 15-week operational budget; Kept Hybrid Event-Driven Microservices (ADR-001) reusing RabbitMQ 3 for ACID sagas (OrderCreated..RefundPaymentCommand) and Modified the Mobility Plane to use already-deployed Redis 7 (ADR-002, later hardened in ADR-009). |
| 2026-11-28 | Nguyễn Tấn Đức | ChatGPT | Evaluate geospatial indexing options (Redis GEO, PostGIS, H3 grid) and draft Mermaid C4 L2/L3 + Sequence diagrams from our container spec. | Generated C4 and sequence skeletons; however, used wrong port numbers (:8080, :5000), omitted chat-review-service (:3006), and routed GPS pings via HTTP polling. | Kept Redis GEO + cityId key partitioning (ADR-003) and Mermaid structural layout; Rejected HTTP polling for live tracking in favor of RFC-6455 WebSocket + Redis Pub/Sub (ADR-004), and Modified every diagram arrow, legend color (#475569, #2563EB, #EA580C, #0D9488), and port (:3000–:3006, :4000–:4004) to match FoodieGo.docx verbatim. |
| 2026-11-28 | Nguyễn Văn Chinh | Claude | Draft Order/Ride State Machine narrative (CREATED..DELIVERED/CANCELLED/FAILED) and verify closure of FoodieGo v1 Appendix A risks R1–R10. | Proposed state table with a uniform 30s driver offline timeout across all states and omitted explicit actor role guards on ASSIGNED -> SEARCHING_DRIVER. | Kept canonical 7-state graph fixing R1/R2/R6/R9; Rejected uniform 30s timeout because it causes false cancellations during 45s cellular drops (QA-02), Modified PICKED_UP grace window to DRIVER_OFFLINE_GRACE_MS = 120000 (120s >> 45s) and added explicit RBAC actor guards (QA-07) per transition edge. |
| 2026-11-28 | Nguyễn Thế Huy | ChatGPT | Audit Bass et al. tactics for QA-01..08 and check negative trade-off impacts (ADR-005 basic Redis SET NX lock). | Generated initial tactic table and ADR-005 SET NX PX 15000 lock draft; omitted negative impacts for Latest-Wins and 120s grace. | Kept SET NX as v1 baseline (ADR-005) to expose concurrency limits cleanly; Modified tactics matrix to record explicit negative QA impacts (e.g., Latest-Wins intentionally drops intermediate burst coordinates; 120s grace delays abandoned-trip escalation) for Step 7 compliance. |
| 2026-11-29 | Nguyễn Tấn Đức | Claude | Act as an ATAM Evaluation Team (Devil's Advocate) challenging GoFood v1 against QA-01, QA-03/QA-08, and QA-04. | Identified two severe risks: head-of-line GPS queue buildup under slow WS clients (RK-01) and ABA stale-writer double-assignment after a GC pause past SET NX TTL (RK-02). | Kept both RK-01 and RK-02 findings as genuine high-severity ATAM risks; Modified Architecture v1 → v2 by writing ADR-009 (Latest-Wins Coalescing + isolated control lane, superseding ADR-002) and ADR-008 (monotonic fencingToken + conditional CAS + Reclaim Sweeper, superseding ADR-005). |
| 2026-11-29 | Nguyễn Văn Chinh | ChatGPT | Cross-check docs/03-atam-evaluation-and-v2.md against FoodieGo.docx R1–R10 and review ADR-006 (danang → hue config partitioning). | Flagged that ADR-006 lacked startup schema/bbox validation (RK-04) and reminded that R7 cross-service FKs in v1 PostgreSQL were still open. | Kept RK-04 validation check (CityConfigManager bbox verification); Modified docs/03 Section 3 to document exact R1–R10 resolutions (forbidding new SQL FKs in GoFood v2 services while scheduling v1 FK cleanup) and preserved editable live peer-review fields per Step 11. |
| 2026-11-29 | Nguyễn Thế Huy | Claude | Review ATAM sensitivity/trade-off points (S1–S6, T1–T4) and verify that RK-03 covers real 45s cellular blackouts (QA-02). | Suggested treating 45s blackout purely as an external network non-risk handled automatically by TCP retries. | Rejected treating mobile dead zones as a TCP non-risk—45s cellular loss exceeds HTTP/WS socket timeouts and triggers server timeout sweepers; Modified RK-03 to mandate DRIVER_OFFLINE_GRACE_MS = 120000 in isOrderTimedOut() plus ordered client location buffer replay (<= 5s). |
| 2026-11-30 | Nguyễn Tấn Đức | Claude | Scaffold zero-dependency Node.js v24 ES-module services (broker-geo-store, location-service, dispatch-matching-service, realtime-gateway) and dual-mode StoreAdapter. | Generated initial service boilerplate using ioredis and ws npm packages, plus a 5,000 ms lock TTL with 2,000 ms queue lease. | Rejected external npm packages (ioredis, ws) to enforce zero-dependency portability (redis-resp.mjs + ws-server.mjs written cleanly in pure Node.js); Modified commitOrderState() to check activeLock.token > fencingToken and tightened lockTtlMs = Math.min(leaseMs - 200, 1800) after SIGKILL testing caught lock-blocking delays. |
| 2026-11-30 | Nguyễn Thế Huy | ChatGPT | Generate test harness boilerplate for driver-simulator.mjs, verify-qa.mjs, and node --test suites covering QA-01..08. | Generated unit test stubs using mocked timers (setTimeout mocks) for the 45s offline test and simulated failover numbers instead of process kills. | Rejected mocked 45s timers and simulated failover; Modified verify-qa.mjs to execute a real 45,015 ms PICKED_UP hold, a real OS SIGKILL of dispatcher-1, 100 concurrent /dispatch/match-direct HTTP races, 800 real burst orders, and 10/10 unit tests in src/tests/*.test.mjs. |
| 2026-11-30 | Nguyễn Văn Chinh | Claude | Review src/realtime-gateway/public/index.html and src/config/city-loader.mjs for alignment with ADR-004, ADR-006, and BC-01. | Drafted Leaflet map HTML that relied exclusively on external CDN tiles with no fallback and hardcoded danang center coordinates. | Kept Leaflet map integration and dark operations HUD; Modified index.html to add an HTML5 <canvas> fallback when offline (ASM-07) and dynamic city switching (danang / hue) backed by /api/snapshot and /ws?cityId=.... |
| 2026-12-01 | Nguyễn Thế Huy | ChatGPT | Draft verification report structure (docs/04-prototype-and-qa-verification.md) and Python matplotlib/Pillow chart script (render_diagrams.py --charts). | Initial chart script used hardcoded sample arrays ([150, 210, 240]) instead of reading qa-verification-results.json. | Rejected hardcoded chart arrays immediately (violates zero-fabrication rule); Modified render_diagrams.py to parse docs/verification/qa-verification-results.json dynamically (40,000 msg/s, 180 ms p95 WS, 2,260 ms p95 match, 2,502 ms failover) and verified both PNGs visually. |
| 2026-12-01 | Nguyễn Văn Chinh | Claude | Draft docs/05-lessons-defense-checklist.md (3 mandatory GoFood questions, 6 Bloom's levels, 9 checklist items) and docs/06-m5-presentation-outline.md (16 slides / 20 min). | Produced generic Bloom's answers and unequal 12-min / 4-min / 4-min speaker splits that omitted the live run-native.mjs demo walkthrough. | Kept the 6-level Bloom's rubric framing; Modified every answer to cite exact repo files, ADRs, lockTtlMs < leaseMs bug fix, and 30,000-driver HCMC scaling steps, and re-balanced Slide 1–16 timings across Chinh (4.5m), Đức (8m), and Huy (7.5m + live demo). |
| 2026-12-02 | Nguyễn Tấn Đức | Claude | Run final cross-document consistency audit across docs/00..06, adr/ADR-001..009, diagrams/, src/, and qa-verification-results.json. | Flagged minor terminology drift (ORDER_TIMEOUT vs SEARCH_TIMEOUT and legacy dispatcher port mentions) across draft sections. | Kept automated consistency diff findings; Modified final prose and tables so container ports (:3000–:3006, :4000–:4004), state names, event names, and measured JSON values match 100% verbatim across Markdown, .docx, and .pptx. |

# Appendix B. Oral Defense Q&A Bank (Topic 3 Mandatory + All 6 Bloom's Levels)

## 2.1 The 3 Mandatory Topic 3 (GoFood) Oral Defense Questions

### Mandatory Q1: Why do driver location updates and order state transitions require different consistency models?

•	Driver Location (LocationUpdated / Redis GEO): Represents ephemeral, continuously overwritten physical state (3,000 drivers × 1 ping / 3s = 1,000 msg/s, ~17.28 GB/day raw). If ping #10 is delayed by 4 seconds and ping #11 has already arrived, ping #10 is obsolete. Eventual / Latest-Wins consistency (ADR-009) is ideal: overwriting pendingByDriver / GEOADD maximizes freshness (p95 = 58 ms E2E WS latency) without stalling queues or saturating PostgreSQL (ADR-007).

•	Order/Ride State (CREATED -> SEARCHING_DRIVER -> ASSIGNED -> PICKED_UP -> DELIVERED): Represents irreversible financial and operational commitments involving customer charges, merchant food preparation, and driver dispatch. Dropping or reordering DriverAssigned or PaymentAuthorized causes double-assigned drivers, unpaid orders, or lost trips. Therefore, the Transactional Plane + State Store requires strict single-winner linearizability (fencingToken + conditional version CAS in commitOrderState, ADR-008) and at-least-once delivery + idempotent consumers (Outbox/Inbox + idempotencyKey).

### Mandatory Q2: What happens to the customer's live map when the broker or WebSocket channel lags, and what level of loss is acceptable?

•	What Happens Under Lag (RK-01, ADR-009): Without backpressure control, queued LocationUpdated frames create head-of-line delay, causing the customer's Leaflet map to render a driver 5–15 seconds behind reality and delaying DriverMatched / OrderStatusChanged popups.

•	How GoFood Responds:

1.	Lane Isolation: Control events (DriverMatched, OrderStatusChanged, SurgeUpdated) and RabbitMQ transactional sagas never share a queue with high-frequency LocationUpdated telemetry.

2.	Latest-Wins Coalescing: location-service tracks lastTimestampByDriver and drops stale/superseded coordinates (300 stale updates cleanly coalesced in Exp 1), keeping p95 WS latency at 58 ms (<= 2,000 ms SLA).

3.	Client Reconnect Sync: When a WebSocket client drops and reconnects, it queries /api/snapshot?cityId=... and replays missed control transitions while immediately receiving fresh GPS frames.

•	Acceptable vs. Unacceptable Loss: Dropping intermediate transient GPS points (LocationUpdated) during saturation is 100% acceptable (the map jumps smoothly to the newest coordinate). Dropping any DriverMatched, OrderStatusChanged, or transactional RabbitMQ event is unacceptable (0% loss permitted).

### Mandatory Q3: How does GoFood expand to a new city (e.g., Hue hue) purely through configuration without core code edits?

•	Four-Layer Config Partitioning (ADR-006, QA-04):

1.	Declarative Registry (src/config/cities.json): Defines id, enabled, geographic bbox ([minLat, maxLat, minLng, maxLng]), center, baseFareVnd, surgeThresholdRatio, and searchRadiiKm.

2.	Hot-Reloading Config Manager (src/config/city-loader.mjs): Polls file mtimeMs every 1,000 ms (reloadIfChanged()) and exposes POST /admin/reload-cities.

3.	Boundary & Partition Isolation: location-service rejects pings outside city.bbox or for disabled cities (400 CITY_DISABLED_OR_UNKNOWN); broker-geo-store / Redis partitions drivers into isolated per-city maps/keys (geoByCity.get(cityId) / geo:drivers:hue); realtime-gateway filters WebSocket broadcasts by client.cityId === event.cityId.

4.	Verified in M4 Exp 4b: Flipping "enabled": true for hue with 0 core code edits transitioned POST /orders from 400 to 50/50 matched Hue orders with 0 cross-city leaks.

## 2.2 Six-Level Bloom's Taxonomy Defense Bank

| Bloom's Level | Expected Examiner Question | Model Answer (Evidence-Backed) |
|---|---|---|
| 1. Remember (Concepts, not rote) | "What is the Latest-Wins Coalescing tactic, and which QA attribute and scenario does it serve?" | It is a Performance tactic (Bass et al.: Bound Queue Sizes / Coalesce Stale Events) that discards superseded state snapshots when newer updates for the same key arrive. In GoFood, it serves QA-06 (ASR-5 Performance) by bounding LocationUpdated backlog so p95 WS latency stays <= 2,000 ms (measured 58 ms). |
| 2. Apply (Trace theory onto diagram) | "Point to your diagrams and explain where Fencing-Token Locking and the 120s Offline Grace are realized." | In c4-l3-dispatch-component.png and seq-order-matching-lock.png, the Fencing-Token Lock Manager inside dispatch-matching-service acquires lock:order:{orderId} from broker-geo-store/Redis before committing SEARCHING_DRIVER -> ASSIGNED via CAS. In state-machine-order-ride.png and seq-gps-realtime-reconnect.png, the Timeout Sweeper checks DRIVER_OFFLINE_GRACE_MS = 120000 whenever an order is in PICKED_UP, preserving the trip during 45s cellular drops (QA-02). |
| 3. Analyze (Delete Component Y) | "What fails if we delete reclaimExpiredLeases (Lease Reclaim Sweeper) or remove fencingToken validation from commitOrderState?" | Deleting reclaimExpiredLeases: Breaks QA-08 (Fault Tolerance). When dispatcher-1 is killed via SIGKILL, any orders currently in its inflight map (6 orders in Exp 3b) stay stuck in SEARCHING_DRIVER until the 120s search timeout expires and fails them—violating <= 10s recovery. Deleting fencingToken check: Breaks QA-03 (Reliability). A stalled dispatcher-1 waking up after lock TTL expiry overwrites dispatcher-2's assignment, causing doubleAssigned > 0 (RK-02). |
| 4. Evaluate (Why A over B + Trade-offs) | "Why did you choose Hybrid Event-Driven Microservices (RabbitMQ + Redis 7) over a Modular Monolith or an Apache Kafka rewrite?" | A Modular Monolith fails QA-06 and QA-08 (single event loop contention and full-app restart on crash). A Kafka + Full Rewrite overloads a 3-person, 15-week team with JVM/KRaft ops and breaks consistency with FoodieGo.docx. Hybrid Event-Driven Microservices (ADR-001) reuses FoodieGo's RabbitMQ 3 for ACID sagas (Outbox/Inbox) and Redis 7 (ADR-003, ADR-009) for sub-ms GEO + Pub/Sub—accepting dual-broker operational discipline as the trade-off. |
| 5. Create (10x Load = 30,000 drivers / 3rd city HCMC) | "New requirement: traffic jumps 10× to 30,000 active drivers (10,000 GPS msg/s) and 8,000 orders/5-min across Da Nang, Hue, and Ho Chi Minh City. What changes in the architecture?" | 1. Shard Redis by City & Zone (ADR-003, ADR-006 triggers): Move from a single shared Redis instance (T4) to per-city Redis Clusters (redis-hcm, redis-danang, redis-hue) keyed by {cityId} so HCMC's 20k+ drivers never contend with Da Nang. 2. Scale location-service & realtime-gateway Horizontally (ADR-009): Place an L7 consistent-hashing router (hash(driverId)) in front of location-service replicas so lastTimestampByDriver coalescing stays local in RAM, and partition WebSocket rooms by city:zone geohash tiles. 3. Upgrade Geo-Index & Broker: Partition dispatch-matching-service consumer groups per cityId (cities.json adds hcm shard connection string) and switch Mobility Telemetry from Pub/Sub to sharded Redis Streams (XADD/XREADGROUP) if multi-consumer analytics pipelines attach. 4. Database Isolation (R7): Complete PostgreSQL schema-per-service split + read replicas for Order Service. |
| 6. Code (Ownership, logic & human review) | "Explain the fencing-token CAS and latest-wins coalescing code. Did AI write it, and what did your team modify or fix?" | In src/broker-geo-store/engine.mjs, acquireFencingLock() increments a monotonic fencingCounter and commitOrderState() checks both currentVersion === expectedVersion and fencingToken >= lastToken && !(activeLock && activeLock.token > fencingToken) (returning 409 STALE_FENCING_TOKEN). In src/location-service/server.mjs, lastTimestampByDriver drops any ping where ts <= prevTs (coalescedCount++). Human Fix: AI-drafted boilerplate initially omitted checking activeLock.token > fencingToken when a lock was re-acquired before an old worker committed, and used lockTtlMs = 5000 > leaseMs = 2000 (which slowed SIGKILL recovery in Exp 3b); Nguyễn Tấn Đức & Nguyễn Thế Huy caught and fixed both invariants (lockTtlMs = Math.max(1000, Math.min(leaseMs - 200, 1800))) and verified them in store-and-lock.test.mjs + verify-qa.mjs. |

# Appendix C. Team Member Contribution Evaluation Matrix

| Member | Primary Roles | M1–M5 Deliverables Owned | Oral Defense Ownership | Contribution Weight (0.5–1.1) | Peer-Confirmed Status |
|---|---|---|---|---|---|
| Nguyễn Tấn Đức | Lead Architect & Prototype Lead | Constraints, load math, ASR-1..5, tactics, C4 L1/L2/L3 & Deployment views, ADR-001/003/006/008/009, ATAM v2 redesign, core src/ services | System synthesis, C4 views, ADR-008 fencing lock, ADR-009 coalescing, live architecture & 10x scaling Q&A | 1.0 (Balanced) | Confirmed by team |
| Nguyễn Văn Chinh | Requirements Owner & Documentation Owner | 00-kickoff, BG-01..05, 7 Stakeholders + Conflict Matrix, UC-01..10, Decree 13/2023, State Machine & Sequence narratives, ADR-002/004/007, R1–R10 table, 05/06 docs, .docx & .pptx compilation, ai-log.md curation | Business drivers, stakeholder conflicts, state machine actor guards, Decree 13/2023 retention (ADR-007), R1–R10 status | 1.0 (Balanced) | Confirmed by team |
| Nguyễn Thế Huy | QA/Test Lead & Prototype Co-Lead | QA-01..08 6-part scenarios, Utility Tree, ADR-005, tactics trade-off audit, ATAM risks RK-01..06, driver-simulator.mjs, verify-qa.mjs, 51/51 unit tests, 04-prototype-and-qa-verification.md, chart verification | Live demo (run-native.mjs), Exp 1–5 measured results, SIGKILL failover & 45s offline sync walkthrough, unit test coverage | 1.0 (Balanced) | Confirmed by team |

(Weights sum to 3.0 across 3 members; all members cross-reviewed every file and practiced answering questions outside their primary domain.)

# Appendix D. SE 403 Pre-Submission Checklist (All 9 Items Verified)

| # | SE 403 Mandatory Checklist Item (PDF pp. 10–11) | Status | Exact Repository Evidence |
|---|---|---|---|
| 1 | Every QA scenario has a numeric response measure and documented metric origin. | DONE | QA-01..QA-08 in docs/01-architectural-drivers.md Section 6 (all 6 parts + Metric Origin column). |
| 2 | Every major pattern, tactic, and technology traces back to at least one ASR. | DONE | Tactics matrix in docs/02-architecture-design-v1.md Section 1 + ASR Traceability in ADR-001..ADR-009. |
| 3 | Every ADR evaluates at least 2 options and states negative consequences. | DONE | adr/ADR-001.md through adr/ADR-009.md (7 Accepted, 2 Superseded; each has >= 2 options + Positive & Negative Consequences). |
| 4 | All architecture views are consistent (names, arrows, protocols) and every diagram has a legend. | DONE | All 8 PNGs + .mmd sources in diagrams/ share FoodieGo v1 + GoFood v2 canonical legend (#475569, #2563EB, #EA580C, #0D9488) and exact container ports (:3000–:3006, :4000–:4004). |
| 5 | Prototype code structure maps directly to the Container/Component view. | DONE | src/ directory layout + complete file mapping table in docs/04-prototype-and-qa-verification.md Section 3. |
| 6 | Verification metrics are genuine measurements with environment description and reproduction steps. | DONE | docs/verification/qa-verification-results.json, charts in docs/verification/, 51/51 unit tests, and reproduction commands in docs/04 Section 2 & README.md. |
| 7 | AI log is updated with non-empty "Kept / Modified / Rejected & Why" rationale. | DONE | ai-log.md contains 18 balanced entries (6 per member across M0–M5) following the 3-Question Rule. |
| 8 | Every team member has read the entire submission and practiced presenting another member's section. | DONE | Cross-review logged in ai-log.md and rehearsal schedule in docs/06-m5-presentation-outline.md. |
| 9 | The team has practiced oral defense at least once (with AI devil's advocate or peer group). | DONE | Internal Devil's-Advocate review (PR-1..PR-4) in docs/03-atam-evaluation-and-v2.md + 6-level Bloom's Defense Bank in Section 2 above. |
