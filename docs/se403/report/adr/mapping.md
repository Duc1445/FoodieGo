# ADR numbering: report and repository

The report numbers its ADRs ADR-001 to ADR-009. The repository folder `docs/ADR` was written by several people over time and uses three numbering styles (`0001-…`, `001-…` and `ADR-001-…`), so numbers collide. This table maps one to the other. Where a report ADR has no repository file, the decision is recorded only in this report.

| Report ADR | Topic | Closest file in `docs/ADR` | Note |
|---|---|---|---|
| ADR-001 | Hybrid event-driven microservices extending FoodieGo v1 | `0002-microservices-architecture.md`, `0003-monorepo-architecture.md`, `ADR-001-Why-Monorepo.md` | Repository ADRs cover the style and the monorepo. `010-live-location-dispatch.md` records the live services added by the merge. |
| ADR-002 | Dual-plane message broker (superseded by ADR-009) | None | Transactional plane behaviour is in `002-strict-outbox-pattern.md` and `0008-event-recovery-strategy.md`. |
| ADR-003 | Redis GEO with per-city keys | `010-live-location-dispatch.md` | The repository decision states "Redis GEO, not PostGIS". |
| ADR-004 | WebSocket and Redis pub/sub | `010-live-location-dispatch.md` | realtime-gateway is described there. The number 004 is taken in the repository by `004-webhook-idempotency.md` and `0004-database-ownership-per-service.md`, which are different topics. |
| ADR-005 | Basic Redis lock (superseded by ADR-008) | None | History only. |
| ADR-006 | Multi-city partitioning by `cities.json` | `010-live-location-dispatch.md` | Fields of `config/cities.json` come from the live-merge spec. |
| ADR-007 | Hot GPS and sampled cold breadcrumbs | `010-live-location-dispatch.md` | The 30-day purge is in `apps/location-service/src/trail.js`. |
| ADR-008 | Fencing tokens, job leases and reclaim sweep | `010-live-location-dispatch.md` | The number 008 is taken in the repository by `008-food-domain-boundaries.md` and `0008-event-recovery-strategy.md`, which are different topics. |
| ADR-009 | GPS backpressure and isolated broker planes | `010-live-location-dispatch.md` | The number 009 is taken in the repository by `009-inventory-reservation-saga.md`, which is a different topic. |

Repository ADRs that have no report ADR: `0001-record-architecture-decisions.md`, `0005-backend-as-source-of-truth.md`, `0006-authentication-strategy.md`, `0007-technology-stack-selection.md`, `001-payment-requested-event.md`, `003-zero-trust-webhooks.md`, `ADR-002-Why-Layered-DDD.md` and `ADR-003-api-foundation.md`. They cover FoodieGo v1 topics outside the architectural drivers of this report.

When this report writes "ADR-008" it always means the fencing-token decision above. To find the repository ADR with the same number, use the file names in this table.
