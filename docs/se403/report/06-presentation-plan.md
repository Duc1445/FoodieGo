## 6.5 Defense presentation plan

The defense is 20 minutes with 24 main slides and a short appendix. Chinh opens, Đức covers the architecture, Huy shows the demo and results, and the whole team answers questions.

| Slides | Topic | Speaker |
|---|---|---|
| 1 | Cover: FoodieGo, real-time food delivery and ride hailing in Da Nang and Hue | Nguyễn Văn Chinh |
| 2 | Team and roles | Nguyễn Văn Chinh |
| 3 to 5 | The problem: one order, four parties; what v1 has and what v2 adds; the four hard parts | Nguyễn Văn Chinh |
| 6 to 9 | Drivers: goals and conflicts, use cases, quality scenarios with numbers, constraints | Nguyễn Văn Chinh |
| 10 | Style: keep the core, add a fast lane (three options compared) | Nguyễn Tấn Đức |
| 11 to 12 | Context and container views: one system, new parts marked | Nguyễn Tấn Đức |
| 13 | Messaging: RabbitMQ for transactions, Redis for movement | Nguyễn Tấn Đức |
| 14 | Matching: 15 s offer, fencing token, 2 s lease, widening radius | Nguyễn Tấn Đức |
| 15 | A 45 s dead zone and the replay of buffered pings | Nguyễn Tấn Đức |
| 16 | Order life cycle: seven states, cash, rides, stuck orders | Nguyễn Tấn Đức |
| 17 | Deployment: one Compose file, two dispatch instances, Prometheus and Grafana; Hue by configuration | Nguyễn Tấn Đức |
| 18 to 19 | The v1 risks R1 to R10 and how the merged system treats them, with the real status | Nguyễn Tấn Đức |
| 20 to 21 | Demo: real screens from the 11 flows (customer, driver, admin, Grafana) | Nguyễn Thế Huy |
| 22 | Measured results E1 to E5 on the Docker stack: target, measurement, Met or Not met | Nguyễn Thế Huy |
| 23 | Lessons: bugs found in real runs, "if we started again", how we used AI | Nguyễn Thế Huy |
| 24 | Questions and answers | Whole team |
| A1 to A7 | Appendix: utility tree, inside dispatch-service, measurement charts, code to architecture map, permission matrix, all screens | Not presented |

## 6.6 Time budget and rehearsal

| Part | Slides | Speaker | Time | Core focus |
|---|---|---|---|---|
| Context and drivers | 1 to 9 | Nguyễn Văn Chinh | 0:00 to 4:30 (4.5 min) | v1 and v2, business goals, constraints (Decree 13/2023), utility tree, QA-01 to QA-08 |
| Architecture and risks | 10 to 19 | Nguyễn Tấn Đức | 4:30 to 12:30 (8 min) | Style choice, C4 views, deployment, state machine, matching and fencing, dead zone, R1 to R10 |
| Demo, results and lessons | 20 to 23 | Nguyễn Thế Huy | 12:30 to 20:00 (7.5 min) | Screens of the 11 flows, E1 to E5 results, lessons, AI use |
| Questions | 24 | Whole team | After the talk | Appendix B question bank |

Rehearsal plan:

1. Each member reads the whole report and practises presenting another member's part once.
2. One full timed run with the demo screens. The talk must end by 20:00.
3. One question round, using Appendix B, where each member answers questions outside their own area.
4. Before the session, check that every number on a slide appears in the report or in the measurement results, and that the Hue and dead-zone screens are present as images in case the live demo fails.
