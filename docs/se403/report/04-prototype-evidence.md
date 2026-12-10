# Section 5. Milestone 4: Prototype — The Merged FoodieGo Stack and Measured QA Evidence

This section describes the system we measured and reports what the measurements showed. The system is the merged FoodieGo stack, started with Docker Compose. The functional test suites and the recorded flows come from the live merge of 9 December 2026, which ran in a cloud sandbox. The load experiments E1 to E5 ran on one laptop on 10 December 2026. Every number in the experiment tables comes from `tests/perf/results/2026-12-10/results.json` or `env.json` in the same folder. E5 is Met. E1 to E4 are Not met, and each subsection says what we know about the reason and what we do not.

## 5.1 The stack we measured

The compose file defines more services than run during a measurement: a one-shot migration runner, and an optional SonarQube pair that we did not start. The other 21 run as long-lived containers.

| Group | Containers |
|---|---|
| Edge | `web` (port 8080 locally, 80 in the base compose file), `gateway` (3000) |
| Domain services | `identity-service`, `restaurant-service`, `order-service`, `inventory-service`, `payment-service`, `chat-review-service` |
| Mobility | `location-service` (3007), `dispatch-1` and `dispatch-2` (3008), `realtime-gateway` (3009), `driver-bot` |
| Data and messaging | `postgres`, `redis`, `rabbitmq` |
| Observability | `prometheus`, `loki`, `promtail`, `tempo`, `grafana` |

The load comes from ten more containers, `load-01` to `load-10`, defined in `tests/perf/docker-compose.perf.yml`. Each one runs the driver-bot image with its own slice of the 3,000 seeded `perf-dn` driver accounts. The bots log in and send GPS through the public gateway exactly as a driver app does. The accounts are split evenly over the ten containers, except for 20 probe drivers that the experiment script drives itself, so that it can time a ping round trip and see its own position arrive on the admin map. Ten containers give the bots ten client addresses. The gateway limits the requests of each client address over a 15 minute window (GPS pings are exempt). We spread the load over ten addresses and left that limit as it is.

The numbers below come from one machine: an MSI Thin GF63 12UC with a 12th Gen Intel Core i5-12450H (8 cores, 12 logical processors), 16 GB of RAM and Windows 10 Home. Docker 29.9.2 under Docker Desktop gave its Linux VM all 12 logical processors and 8.17 GB of memory. The Node.js version was v24.21.0. The stack, the ten load containers, Prometheus scraping and the experiment script all share those 12 processors and that memory, so the load generator competes with the system under test. This limit applies to every number in this section.

Compose v5.6.1 on this host refused `docker compose up --build`, because its build step asked for a file system permission. We did not turn that check off. We built each image with `docker build -f apps/<service>/Dockerfile` under the tags that compose uses, and started the stack with `docker compose up -d --no-build`. The Dockerfiles did not change, and the images were built from the current source.

Three collectors feed the results. `docker stats` samples CPU and memory of every container every 5 s. The gateway's Prometheus counter `http_server_requests_total` gives accepted pings and status codes. An admin WebSocket on the Da Nang channel, the same one the live map page uses, times how long a probe's ping takes to arrive as a `LocationUpdated` frame. Before each experiment the runner checks that no order is in flight and that `config/cities.json` is unmodified, then restarts the gateway so its in-memory rate limiter starts empty.

## 5.2 Running it again

```
docker compose up -d --build
pnpm demo:reset
pnpm test:unit
node --test --test-concurrency=1 tests/e2e/api/*.test.mjs
node --test --test-concurrency=1 tests/e2e/destructive/*.test.mjs
PW_CHANNEL=chrome pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.config.ts
pnpm --filter web exec playwright test -c ../../tests/e2e/playwright.evidence.config.ts
node tests/e2e/demo.mjs
```

The last two commands record the 11 flows with video, screenshots and trace, and open the four-window demo. On our laptop the first command needed the workaround described in Section 5.1. The load experiments run from the repository root in this order:

```
docker compose up -d
pnpm demo:reset
node tests/perf/seed-drivers.mjs
docker compose -f docker-compose.yml -f tests/perf/docker-compose.perf.yml up -d load-01 load-02 load-03 load-04 load-05 load-06 load-07 load-08 load-09 load-10
node tests/perf/run.mjs E1 E2 E3 E4 E5
```

Four details cost us time and are worth knowing before a re-run.

- `pnpm demo:reset` truncates the users table, so the `perf-dn` accounts disappear. Run `seed-drivers.mjs` again and restart the load containers after every reset.
- `pnpm demo:reset` does not clear Redis. Driver keys from earlier seeds stayed behind as ghost drivers. They inflated the online counts and the dispatch candidate lists in our first two batches. Before the clean batch we deleted the keys `gf:drv:*`, `gf:geo:*`, `gf:trail:*`, `gf:dispatch:lost*` and `gf:surge*`, and nothing else in Redis.
- Payment-service unit tests need `DATABASE_URL`. The location-service and geo tests read `config/cities.json`, which the e2e `setEnabled` call rewrites, so run `git checkout config/cities.json` before the unit tests.
- Bots log in at roughly 3 to 9 per second overall, while the gateway is also carrying the pings of bots that are already online. A fleet of 3,000 takes several minutes to come up, and on this machine it never came up completely.

## 5.3 Test suites

The suites below ran on the live merge of 9 December 2026, on the full compose stack without SonarQube, after `pnpm demo:reset`. They are copied from `docs/v2-integration-status.md`.

| Suite | Passed | Note |
|---|---|---|
| Unit tests, every package and app | No failures | Counts per package below. |
| API end-to-end (`tests/e2e/api`) | 125/125 | The last complete run had two failing tests, 11a and 12. Both were fixed afterwards and tests 09 to 14 passed again, but there is no single complete run after the last fix. |
| Destructive failure tests (`tests/e2e/destructive`) | 8/8 | Includes killing a dispatcher and stopping services. |
| Playwright, older browser suite (`tests/e2e/browser`) | 13/13 | |
| Playwright, evidence flows (`tests/e2e/evidence`) | 11/11 | One flow per recorded video, see Section 5.5. |

| Package | Tests | Package | Tests |
|---|---|---|---|
| order-service | 134 | dispatch-service | 38 |
| identity-service | 35 | inventory-service | 22 |
| food-service | 19 | payment-service | 17 |
| location-service | 14 | chat-review-service | 11 |
| geo | 8 | driver-bot | 8 |
| realtime-gateway | 8 | contracts | 14 |
| gateway | 23 | platform-sdk | 7 |
| web | 47 | restaurant-service | 5 |
| rabbit | 5 | shared-auth | 5 |
| realtime | 5 | | |

The web package also has 7 skipped tests. The food-service package is not deployed in the compose stack.

## 5.4 Measured QA evidence, E1 to E5

Each experiment has a target from a quality scenario in Section 1, a method, a table of measured values and a verdict. A verdict is Met only if every part of the target holds. We did not change application code to improve a number. We re-ran an experiment only after a script error or after we found ghost drivers in Redis, and every run file stays in `tests/perf/results/2026-12-10/runs/`. E4 and E5 report one pass or fail value per part, so they are shown as tables only.

### 5.4.1 Summary and the size of the fleet

<!-- evidence-table -->

The fleet that came online was smaller than the fleet we asked for in every experiment. In E1 the four steps asked for 500, 1,000, 2,000 and 3,000 drivers, and 498, 985, 1,661 and 2,283 were online when each step started. E2 started with 1,372 online, E3 with 298, and E4 with 984 of a reduced fleet of 1,000. A verdict that depends on 3,000 drivers is therefore a verdict for the fleet we actually ran, on this laptop. We have no measurement from bigger hardware.

### 5.4.2 Runs, script errors and configuration changes

The runner stores every attempt. The file `results.json` merges the newest completed run of each experiment, and its `meta.runs` list has an entry for every attempt.

| Experiment | Runs | Script errors | Completed |
|---|---|---|---|
| E1 | 3 | 1 | 2 |
| E2 | 3 | 1 | 2 |
| E3 | 4 | 2 | 2 |
| E4 | 9 | 8 | 1 |
| E5 | 1 | 0 | 1 |

We had set ourselves a limit of three runs per experiment. E3 and E4 went past it because their early failures came from the environment, not from the experiment. E4 stopped eight times: twice with orders left in flight by an earlier run, twice because bots did not go offline in time, once because the saturated gateway dropped a snapshot request, twice with an HTTP 429 from the per-IP limit, and once as a knock-on of an aborted E3. E1, E2 and E3 completed once while ghost drivers were still in Redis. We kept those files for audit, flushed the ghost keys, and re-ran E1 to E4 from a clean state. The results below for E1 to E4 come from that clean batch. E5 uses no drivers, so its single run, made earlier, is the one reported.

The file `meta.configChanges` has five entries, one per experiment: a restart of the gateway before the run, to reset its in-memory per-IP rate limiter. We changed no compose setting and no Docker Desktop resource. We changed test code in four commits. Commit 7b339ad makes the experiments record how many drivers came online instead of aborting when the stack cannot bring the whole fleet up. Commit 024ce90 keeps polling when one snapshot request fails. Commit 88e58c8 restarts the gateway before E4 part C. Commit b035a1b lets E4 run with a smaller fleet, slows its polling of Hue orders to every 5 s, and records the fleet size in the result. None of the four touches `apps/` or `packages/`.

### 5.4.3 E1: GPS streaming (QA-06)

The target is at least 1,000 accepted pings per second with 3,000 drivers online, and a map latency of at most 2,000 ms at the 95th percentile.

Method. The fleet grows in four steps of 500, 1,000, 2,000 and 3,000 drivers, held for 120 s, 120 s, 120 s and 300 s. During each step the 20 probe drivers ping every 3 s. The script times each probe's ping round trip, and the time from the ping until the same position arrives on the admin map socket. The accepted rate is the gateway's rate of 2xx answers to pings over the last 30 s of the step. A step counts as sustained only if it reaches both numbers of the target. Only pings answered with 202 count for the round trip, and only positions that reached the map socket count for the map latency (1,776 and 1,613 samples in the last step), so the latency figures for the loaded steps are, if anything, too low.

| Step (target / online) | Accepted pings per second | 5xx answers | Ping round trip p50 / p95 (ms) | Map latency p50 / p95 / p99 (ms) |
|---|---|---|---|---|
| 500 / 498 | 183 | 0 | 15 / 49 | 101 / 110 / 118 |
| 1,000 / 985 | 211 | 0 | 2,023 / 5,492 | 2,012 / 4,372 / 5,408 |
| 2,000 / 1,661 | 270 | 1,163 | 2,005 / 6,383 | 2,007 / 4,505 / 6,111 |
| 3,000 / 2,283 | 259 | 7,000 | 2,088 / 6,867 | 2,105 / 5,213 / 6,618 |

![E1 accepted pings per second over the run. The shaded bands are the four steps and the dashed line is the target of 1,000 per second.](../figures/chart-e1-throughput.png)

![E1 map latency by step at p50, p95 and p99, against the target of 2,000 ms.](../figures/chart-e1-map-latency.png)

![E1 average CPU of the twelve busiest containers over the whole run, where 100% is one core.](../figures/chart-e1-cpu.png)

In the first step, with 498 drivers online, nothing failed and the map latency at the 95th percentile was 110 milliseconds. From the second step on the median ping round trip was about 2 seconds (2,023, 2,005 and 2,088 milliseconds in the three steps) and the map latency at the 95th percentile ranged from 4,372 to 5,213 milliseconds. We have not traced where a delay of that size comes from. The accepted rate rose only from 183 to a highest 10-second sample of 292 pings per second while the number of online drivers grew from 498 to 2,283. The third step had 1,163 answers in the 5xx class and the fourth had 7,000, plus 2 refused with 429. The results do not record which component produced the 5xx answers.

The CPU chart points at the gateway first. It averaged 84% of one core and peaked at 133.99%. The location-service averaged 67.2% and peaked at 76.26%. The ten load containers averaged between 9.4% and 11.5% of one core each, so we read the load generator as not CPU-limited, although it shares the machine (Section 5.1). The averages of all containers add up to roughly 3.4 cores, well under the 12 processors that Docker Desktop gave the stack. Our reading is that two single processes, the gateway and then location-service, were running close to their limit while the rest of the machine had room. We did not profile either of them, so this is an interpretation of the numbers and a verified cause remains open.

The value `maxSustainedDrivers` is 0 because no step reached both halves of the target. Read it with two facts in mind. The first step met the latency half, with a map latency at p95 of 110 ms. And a fleet that pings every 3 s needs 3,000 drivers online to send 1,000 pings per second. The first three steps could never have reached the rate half of the target, and the last step, with 2,283 drivers online, would have fallen short of it even if the stack had accepted every ping. Against the 2,283 drivers that were online, a ping every 3 s is roughly three times the accepted rate, which was 259 per second.

Verdict: Not met. The stack did not accept 1,000 pings per second, and it did not reach 3,000 online drivers.

### 5.4.4 E2: peak matching (QA-01, QA-07)

The target is a time to ASSIGNED of at most 10 s at the 95th percentile and an error rate below 1%, with surge above 1.0 when demand is more than 1.5 times supply (the script does not score the surge condition). The same run checks that wrong-role and forged requests are refused (QA-07).

Method. After asking for the full 3,000-driver fleet, the script creates 800 ride requests in 300 s, one every 375 ms, from 40 customer accounts in Da Nang. For each order it times the span from the answer that created the ride to the `OrderStatusChanged` event for ASSIGNED on the admin map socket, and reads the time of the first offer from the offer record in Redis. A second lane then takes 80% of the drivers offline and creates 300 rides in 60 s to look at surge under short supply. Finally the script sends 100 calls each of three requests that must be refused: no token, a customer token accepting an offer, and an admin token signed with the wrong secret. The run started with 1,372 drivers online.

| Measure | p50 | p95 | p99 | max |
|---|---|---|---|---|
| Time to first offer, 800 rides (ms) | 255 | 840 | 1,011 | 6,253 |
| Time to ASSIGNED, 800 rides (ms) | 4,659 | 21,202 | 36,300 | 80,299 |
| Time to ASSIGNED, short-supply lane (ms) | 6,133 | 32,546 | 59,265 | 67,039 |

| Item | Value |
|---|---|
| Ride requests answered 2xx | 800 of 800 |
| Orders FAILED / left unmatched | 0 / 0 |
| Error rate | 0 |
| Surge multiplier in the normal run | 1.0 in every sample |
| Highest surge multiplier in the short-supply lane | 2.5 |
| Rides that reached ASSIGNED in the short-supply lane | 273 of 300 |
| Wrong-role and forged requests refused | 300 of 300 |

![E2 time to first offer and time to ASSIGNED at p50 and p95, against the target of 10 s.](../figures/chart-e2-match-time.png)

![E2 surge multiplier over time in the normal run and in the short-supply lane.](../figures/chart-e2-surge.png)

Dispatch finds a candidate quickly: the first offer went out after 255 milliseconds at the median and 840 milliseconds at the 95th percentile. The first-offer time comes from polling the offer record in Redis five times per second, so it has a resolution of a fifth of a second. The delay builds up after that. The median time to ASSIGNED was 4,659 milliseconds, the 95th percentile was 21,202 milliseconds and the slowest order took 80,299 milliseconds. Errors were zero, no order was left unmatched, and all 300 forged or wrong-role requests were refused. Surge stayed at 1.0 in the normal run. In the short-supply lane the multiplier read 2.5 in the first samples (t = 13 s and 16 s on the lane clock), fell to 1.0 from t = 22 s, stayed there until t = 124 s while most of the 300 rides were being created, and reached 2.5 again at t = 154 s. The chart counts from the first sample, so its times are 13 s lower. The script does not record demand or supply, so we cannot say whether surge followed the 1.5 ratio in the lane. The results file does not record what happened to the other rides of the short-supply lane, the ones that did not reach ASSIGNED.

The shape of the tail matches the bot code, which matters for how to read the verdict. A bot accepts an offer with probability 0.85 and otherwise ignores it, and an accepting bot waits between 2 and 6 s first (`apps/driver-bot/src/bot.js`). Dispatch keeps one live offer per order, and an offer lasts 15 s. When the first driver ignores the offer, which happens for about 15% of the orders, the order waits out the whole window before the next driver hears about it. That group is larger than the slowest 5% of orders, so the 95th percentile is expected to land in it however fast dispatch is. Our reading is that the simulated drivers set a floor under this number. Real drivers could accept more or less often, and we have no data on that.

Verdict: Not met. The 95th percentile of the time to ASSIGNED was 21,202 milliseconds against a target of at most 10 s. The error and role-guard parts of the target held. We do not score the surge part, because the script does not test it and the lane shows a long stretch at 1.0.

### 5.4.5 E3: dispatcher failover (QA-03, QA-08)

The target is no double assignment, a reclaim in at most 10 s, and all 150 orders settled in at most 60 s.

Method. The script resets and reseeds the data, restarts the bots, waits up to four minutes for the fleet, and restarts the gateway. It then creates 150 ride requests at once from 40 customer accounts. About 3 seconds after the last order was created it kills `dispatch-1` with the admin demo action `kill-dispatcher`, and it stops compose from restarting that container. It then reads the admin order list every second. The reclaim time is the span from the kill command until the `dispatch_reclaims_total` counter of `dispatch-2` first rises. All orders are settled when each one is ASSIGNED, PICKED_UP, DELIVERED, CANCELLED or FAILED. A double assignment is a driver who holds two active orders (ASSIGNED or PICKED_UP) in one sample. The settle time is counted from the moment the 150th ride request was created, which was about 2 s after the first request was sent. Counted from the first request it would be about 66 s, so the target is missed either way.

| Item | Value |
|---|---|
| Drivers online when the orders started | 298 |
| Orders created | 150 of 150 |
| Reclaim after the kill | 251 ms |
| Orders on a driver that also held another active order | 0 |
| Most drivers holding two active orders at once | 0 |
| Time from the last order created until all 150 were settled | 63.9 s |
| Final states | ASSIGNED 105, PICKED_UP 45 |

![E3 timeline of the failover run: orders created, dispatch-1 killed, dispatch-2 reclaiming, all orders settled.](../figures/chart-e3-failover.png)

Two of the three conditions held. In every one-second sample no driver held two active orders, and when the last order settled all 150 were ASSIGNED or PICKED_UP, so none was lost or cancelled. The last order settled 63.9 seconds after the 150th ride was created (66,105 ms on the run clock that the chart uses), against a target of at most 60 s.

The reclaim time needs a careful reading. The script stops its clock at the first rise of the `dispatch_reclaims_total` counter of `dispatch-2`, which is the first reclaimed job. The oldest lease expires first. A lease taken just before the kill runs out up to 2 s after it, and the sweep that notices it runs every 500 ms (Section 2). The counter also rises for any expired lease, including one lost to a stall under load, so a rise right after the kill suggests the takeover without proving it. The value of 251 milliseconds is the time to the first reclaim, and the takeover of every job took at least that long. dispatch-1 stayed down for the rest of the run, so every assignment after the kill was made by dispatch-2. We did not record how many orders were still unassigned at the kill.

Only 298 drivers were online when the orders started, although the script had waited up to four minutes for the fleet after a reset and reseed. Bots log in slowly (Section 5.2), and we did not look into why this run was slower than the others. We did not record the search radius or the number of offers per order, so we cannot say what made the last orders take until 63.9 seconds. The radius schedule (2 km, widening at 40 s and 80 s) and the 15 s offer window are the obvious suspects (Section 4, S1), but this run cannot confirm them.

Verdict: Not met, because the time to settle was 63.9 seconds against a target of at most 60 s.

### 5.4.6 E4: offline grace and Hue (QA-02, QA-04)

The target is that no trip is cancelled, that a replay finishes in at most 5 s, that Hue runs after a configuration change with no code change, and that there are 0 cross-city leaks.

This experiment ran with a reduced fleet. The plan was 3,000 drivers, as in E1 to E3. The stack could not bring that many online, and the earlier attempts failed for the reasons in Section 5.4.2, so we lowered the fleet. The run reported here used 1,000 requested bots, of which 984 came online. Part C polls the orders of 10 Hue customers, and at the start it polled every 300 ms. According to a note in the script, that polling used up the gateway's per-address request limit for this host in under 3 minutes, and it produced 429 answers, so we slowed it to every 5 s. The results for part B in particular are for a thousand-bot fleet and do not describe the behaviour at 3,000.

Method. Part A takes one driver through a ride to PICKED_UP, keeps it silent for 45 s while the script reads the order status every 5 s, then sends a replay batch of 15 points covering the silent period. Part A runs before the fleet starts, so it measures the unloaded case. Part B starts the fleet, then uses the admin demo action `dead-zone` to silence 20 bots in each of the ten load containers for 45 s, 200 in all. It counts online drivers whose last accepted ping is older than 10 s, at the peak and 60 s after the dead zone ended. Part C enables Hue with the admin demo action, starts sixty Hue bots, places 50 rides from 10 Hue customers, and counts leaks. Part B ends by stopping the Da Nang bots, so part C runs with only the Hue bots online. The script finishes with `git diff` on `apps/` and `packages/`.

| Part | Item | Value |
|---|---|---|
| A | Silence | 45 s |
| A | Order status at every check during the silence | PICKED_UP |
| A | Replay batch | 15 points, accepted with 202 in 38 ms |
| A | Trip outcome | DELIVERED |
| B | Bots requested / online at the start | 1,000 / 984 |
| B | Bots silenced for 45 s | 200 |
| B | Online drivers with no ping for 10 s, at the peak | 221 |
| B | The same count 60 s after the dead zone ended | 76 |
| C | Hue rides placed / matched | 50 / 50 |
| C | Cross-city leaks counted | 1 |
| C | Changed code files in `apps/` and `packages/` | 0 |

Part A shows what QA-02 asks for. The order stayed PICKED_UP for the whole silence, the server accepted the replay batch in 38 milliseconds, and the trip ended DELIVERED. That time is the server's answer to the batch request on an unloaded stack. In part B, 221 drivers were stale at the peak, 21 more than the 200 silenced bots. We did not check which drivers made up the count. 76 were still stale 60 s after the dead zone ended. We did not investigate those 76, and the target does not cover them. In part C all 50 rides found a Hue driver and the code did not change.

The counted leak is the reason for the verdict. The script adds four counters into one number. They are the Hue driver ids seen on the Da Nang map channel, the Hue drivers seen in the Da Nang snapshot, the frames on the Da Nang channel that carry another city's id, and the Hue orders matched to a driver that was not on the Hue list. The result file stores only the sum, which was 1. We therefore know that one check counted one event, and we do not know which check or whether it was a real leak. Some of the checks compare against a list of Hue drivers collected from snapshots during the run, so a Hue bot that came online after the last snapshot would be counted wrongly. We have not checked which case happened, and we did not repeat the experiment to find out. The API test `tests/e2e/api/11-surge-hue.test.mjs` and the evidence flow `06-hue-city` cover the same isolation and passed, but they are not part of this experiment and do not change its verdict.

Verdict: Not met, because 1 cross-city leak was counted and the target is 0. The replay, trip, Hue matching and code-change parts of the target held on the reduced fleet.

### 5.4.7 E5: order success while chat is down (QA-05)

The target is at least 99.9% of orders succeeding while chat-review-service is stopped.

Method. Twenty customer accounts place 1,000 cash food orders, one cart item each. When order 500 starts, the script stops the `chat-review-service` container. It restarts the container after the last checkout. Once per second during the outage it asks the gateway for the chat messages of one order. After a further 60 s it reads every order from the admin order list. An order succeeded if its checkout was accepted and the order is in the list and not FAILED. The script stays under the gateway's per-address limit and counted 2,089 gateway requests.

| Item | Value |
|---|---|
| Orders placed | 1,000 |
| Chat-review-service stopped at order | 500 |
| Checkouts answered 2xx | 1,000 |
| Checkouts answered 429, other 4xx or 5xx | 0 |
| Orders that succeeded | 1,000 (100%) |
| Orders missing from the final list | 0 |
| Chat requests during the outage | 12, all answered "service unavailable" |
| Chat answer time, p50 / slowest (ms) | 8 / 824 |

Order intake did not depend on chat. All 1,000 orders succeeded, and the 12 chat requests received the degraded "service unavailable" answer. The slowest chat answer took 824 milliseconds and the median took 8. That fits the short chat deadline and circuit breaker that the gateway applies (QA-05 in Section 1), although the script does not record the breaker state.

The experiment has limits. Cash orders skip the payment saga, so card and wallet orders were not tested. No restaurant accepts the orders in this script, so they should stay in CREATED (the script records only that none was FAILED 60 s later). The result covers checkout and stock handling during the chat outage. It does not follow orders through to delivery, and the script starts no driver fleet.

Verdict: Met.

## 5.5 The 11 recorded flows

Eleven end-to-end flows ran on the live stack on 9 December 2026 with Playwright. Each has a video, numbered full-page screenshots and a trace. The videos are assets of the GitHub Release [e2e-evidence-2026-12-09](https://github.com/Duc1445/FoodieGo/releases/tag/e2e-evidence-2026-12-09), which is a pre-release. A file named in the table opens from `https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/<file>`. Flows 1, 2, 5, 6 and 8 also have a second video of another actor on the same Release, named `-driver`, `-merchant`, `-customer` or `-grafana`. The traces are in `evidence.zip` on the Release. The screenshots and the index are in `docs/e2e-evidence/2026-12-09/`.

| Flow | What it shows | Video file |
|---|---|---|
| 01 | Cash food order end to end, with live map, chat and restaurant review | `01-food-cash-order__video.webm` |
| 02 | Ride booking, offer modal, trip, driver review and a customer cancel | `02-ride-booking__video.webm` |
| 03 | A declined offer and an expired offer both move on to the next driver | `03-offer-decline-expire__video.webm` |
| 04 | Admin live map with 300 bots driving on OpenStreetMap roads | `04-admin-live-map-bots__video.webm` |
| 05 | Peak-hour surge shown to the customer, then back to 1.0 | `05-surge-peak__video.webm` |
| 06 | Hue enabled, city switch, a ride booked and delivered in Hue | `06-hue-city__video.webm` |
| 07 | A 45 s dead zone, then the offline replay, and the trip stays alive | `07-dead-zone__video.webm` |
| 08 | `dispatch-1` killed, `dispatch-2` takes over, the order is still assigned | `08-dispatcher-failover__video.webm` |
| 09 | Stuck PICKED_UP orders handled with the two admin buttons | `09-stuck-order-resolve__video.webm` |
| 10 | A 401 and 403 matrix rendered from real gateway responses | `10-authz__video.webm` |
| 11 | The GoFood Live dashboard in Grafana, full screen | `11-grafana-dashboard__video.webm` |

The sandbox that recorded the flows could not reach the map tile and photo servers, so the maps and food photos are grey. Markers, routes and bot dots are real.

## 5.6 Remaining limitations

These come from `docs/v2-integration-status.md`. Section 6.3 adds the payment gateway, the open branch-review findings and the missing GitHub Actions run.

- A dish added by a restaurant has no row in `inventory_stock`, so an order for it becomes FAILED. There is no page or API to add stock. Only `pnpm demo:reset` refills 1,000 portions per dish.
- With the demo data, adding a new dish returns 400, because the category and restaurant ids are not valid UUIDs.
- A webhook with a correct signature that points to a payment that does not exist is answered with 200, and the worker retries it every second without a limit.

The measurements add these limits:

- All five experiments ran on one laptop that also hosted the load generator. E1 to E4 never reached the fleet the targets assume.
- E2 and E3 use simulated drivers that ignore some offers, which sets a floor under their matching times. We have no data from real drivers.
- E3 times the first reclaim, not the last, and E4 stores a single leak total instead of the four checks behind it.
- E4 ran with 1,000 bots instead of 3,000, and part A ran with no fleet online.
- `pnpm demo:reset` leaves driver keys in Redis, and the experiments only run correctly after those keys are flushed.
