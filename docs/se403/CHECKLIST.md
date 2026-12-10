# SE 403 submission checklist (FoodieGo)

> Page numbers were read from the 78-page build. The final report has 79 pages: from Section 1.6 onward a page number may be one higher.

Checked against `FoodieGo_SE403_Architecture_Report.docx` (78-page PDF render, page numbers are PDF pages and match the report's own "Page n of 78" footer and table of contents) and `FoodieGo_SE403_Presentation.pptx` (35 slides: `n` 1-26, then appendix A1-A9 = file positions 27-35). Requirements follow the SE 403 brief (`CMUSE 403 - Group Project Descriptions.docx`, Topic 3 and the M1-M5 table).

Status rule: OK = complete in the report and shown in the deck (a summary is enough). Partial = complete in the report but not in the deck, or short in one of them. Missing = not in the report.

| # | Requirement | Report page(s) | Deck slide(s) | Status | Note |
|---|---|---|---|---|---|
| 1 | At least 6 QA scenarios, each with all 6 parts | p.15 (1.6) | 8 | OK | 8 scenarios, QA-01..QA-08; every row has source, stimulus, environment, artifact, response and response measure (all 48 cells non-empty), plus a metric-origin column. Deck slide 8 shows only scenario, stimulus and target (3 of the 6 parts), which counts as a summary. |
| 2 | Utility tree | p.16 (Fig. 1 + leaf table), p.17 (ranking rationale) | A1 (position 27) | OK | 6 attributes, 8 leaves, each ranked (H,H) / (H,M) / (M,H) and mapped to QA-01..QA-08. |
| 3 | C4 level 1 (context) | p.26 (Fig. 3) | 11 | OK | 4 user roles plus 2 external systems (payment provider, OpenStreetMap); legend present. |
| 4 | C4 level 2 (containers) | p.27 (Fig. 4) | 12 | OK | New services (location, dispatch x2, realtime-gateway) marked as NEW; legend present; code-to-architecture table on pp.31-32 (deck A6, position 32, has the short version). |
| 5 | C4 level 3 (components) | p.28 (Fig. 5); text on p.25 (2.5.1 item 3) | A2 (position 28) | OK | Components of dispatch-service. Report text now says "ten numbered parts" and Fig. 5 shows ten numbered boxes. |
| 6 | Deployment view | p.28 (Fig. 6) | 17 | OK | Docker Compose stack, 21 long-running containers (24 compose services), production direction marked design only. |
| 7 | At least 5 ADRs | pp.33-43 (ADR-001..009), numbering map pp.43-44 | 18 | OK | Report: 9 ADRs (7 Accepted, 2 Superseded), each with context, 3 options, decision, positive and negative consequences, ASR traceability (checked per ADR). Deck slide 18 lists ADR-001, 003, 004, 006, 007 and, by "replaces", ADR-008 (for 005) and ADR-009 (for 002), each with the QA it serves. |
| 8 | ATAM with at least 3 scenarios | pp.46-47 (4.2.1-4.2.3), pp.49-50 (4.5 peer review record, PR-1..PR-4) | 19 | OK | Report: 3 analyses covering 6 scenarios (QA-01/06, QA-03/08, QA-04/05). Deck slide 19 shows the ATAM findings and the v2 response; the three scenario groups are named only in its speaker notes. |
| 9 | Risks, sensitivity points, trade-offs | p.45 (S1-S6, T1-T5), p.48 (RK-01..RK-06, NR-01..NR-04), p.49 (R1-R10) | 19 (RK-01..RK-04, S1-S6, T1-T5), 20 (R1-R10 fixed), 21 (R7, R10 still open) | OK | Report: 6 sensitivity points, 5 trade-off points, 6 risks, 4 non-risks. RK-01..RK-03 now cite the measured Section 5 verdicts (E1, E3, E4: Not met) on p.48. Deck slide 19 does not show RK-05, RK-06 or NR-01..04. |
| 10 | Design v2 (revised design) | pp.50-51 (4.6 v1 to v2 table, 4 changes), pp.41-43 (ADR-008, ADR-009 supersede ADR-005, ADR-002), pp.29-30 (fenced matching flow, 2.6.1) | 19 (column "What design v2 changed"), 18 (supersession), 14, 15 | OK | Slide 19 states what changed after the ATAM review. Slides 14 and 15 show the v2 mechanisms (fencing token, grace and batch replay). |
| 11 | Measurements proving at least 2 QAs | pp.54-62 (summary table p.54, E1 pp.55-57, E2 pp.57-59, E3 pp.59-61, E4 pp.61-62, E5 p.62) | 24 (results table), A3-A5 (positions 29-31, E1-E3 charts), 25 (lessons) | Partial | Only 1 QA is proven by a Met verdict: QA-05 (E5, 1,000 of 1,000 orders OK, Met). E1-E4 are Not met, so their data is evidence, not proof: QA-06 (E1), QA-01 and QA-07 (E2), QA-03 and QA-08 (E3), QA-02 and QA-04 (E4). Verified against `tests/perf/results/2026-12-10/results.json` (E1-E4 `met: false`, E5 `met: true`). Report and slide 24 both say Not met. |
| 12 | Contribution evaluation | p.77 (Appendix C) | 2 (roles only) | OK | Per member: roles, deliverables owned, oral-defense ownership, weight, peer-confirmed status. All three weights are 1.0 with no commit or hours basis. Deck shows roles, not weights. |
| 13 | AI-use appendix | pp.68-73 (Appendix A) | 25 (card "Using AI responsibly") | OK | 27 entries, 9 per member; every entry has a non-empty Kept / Modified / Rejected and why. |

Counts: OK 12, Partial 1, Missing 0.

## Open items

1. Only QA-05 is proven Met (E1 to E4 are Not met). The brief asks for measured proof of at least 2 QAs. Options: a re-run that brings the fleet online for E3 or E4, or state the sub-results that held per QA without changing a verdict (E3: 0 double assignments, reclaim 251 ms; E2: 300 of 300 forged calls refused; E4 part A: trip kept, replay 38 ms). Do not call these proven while the experiment verdicts read Not met.
2. Report section 6.5 and 6.6 (pp.66-67, source `report/06-presentation-plan.md`) still describe the old deck: "24 main slides", appendix "A1 to A7", speaker blocks 1-9 / 10-19 / 20-23 and Q&A on slide 24. The deck now has 26 main slides plus A1-A9, with ADRs on 18, the ATAM and design v2 on 19, results on 24 and Q&A on 26. Update the slide map and the time budget.
3. Deck wording, small: slide 2 role titles differ from the report cover and Appendix C ("Team leader and lead architect" against "Lead Architect & Prototype Lead", and so on). A2 speaker notes name parts that are not in Fig. 5 (city settings loader, lock manager, order state machine, timeout sweep). Slide 8 shows 3 of the 6 QA parts, slide 2 has no contribution weights, and slide 19 does not name the three ATAM scenario groups on the slide itself (notes only). None of these changes a grade under the rule above.
4. Known open design items that the report and deck already state as open, so no wording fix is needed: RK-04 (no start-up validator for `config/cities.json`), R7 (only the chat_review schema is split), R10 (TLS, backups and alerts are design only), VNPay not done.
