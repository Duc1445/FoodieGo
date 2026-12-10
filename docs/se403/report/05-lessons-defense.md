# Section 6. Milestone 5: Lessons Learned, Postmortem and Presentation Plan

## 6.1 What we learned by merging the prototype into the real system

The prototype was a fast way to prove the ideas, but a poor base for a product. Moving its logic into FoodieGo took the whole of 9 December. Four things surprised us.

- Only the logic carried over. The prototype kept all data in memory, used a hand-written Redis client and drew drivers as random dots. None of that could stay. We kept the rules (fencing token, leased queue, dead-zone grace, radius schedule, surge formula) and rebuilt the rest on PostgreSQL, Redis (with the `ioredis` client) and RabbitMQ. Bots became real driver accounts that log in and send GPS through the same API as a human driver.
- The prototype had security holes we would otherwise have copied. A review of the prototype found three. Any logged-in driver or customer could change the state of any order, because only the role was checked. The `driverId` of a replayed location batch came from the request body. The snapshot and the WebSocket needed no login, and CORS was open to everyone. In the merged system, order-service is the only writer of order state and checks the owner. The driver identity comes from the JWT only. Every WebSocket needs a token. Each of the three has an end-to-end test that expects 401 or 403.
- The prototype had one gap in the flow. When a driver gave an order back, nothing put it into the queue again. In the merged system, a returned order goes back to SEARCHING_DRIVER through order-service and the job re-enters the queue.
- One old bug shaped a rule, not code. In the prototype, a lock lifetime longer than the queue lease made a killed instance's orders wait. In the merged system, the order lock key is simply overwritten by a higher fencing token, and the real guard sits in the database: order-service locks the order row and rejects a stale token with 409. The reclaim therefore does not wait for any lock to expire.

Smaller lessons from the same day:

- ADR numbers 004, 008 and 009 of the SAD collide with different ADRs in `docs/ADR/` of the repository. We kept the SAD numbers and added a mapping table, plus a link to `docs/ADR/010-live-location-dispatch.md`.
- Cash on delivery had to be the main path from the start. A cash order skips the payment saga, gets `COD_PENDING`, and records `CashCollected` on delivery. A cash order must never trigger a refund.
- The 114 API tests that existed before the merge acted as a safety net. Only the tests that encoded the old "driver picks a waiting order" flow had to be rewritten.

## 6.2 Bugs the real runs found

We ran the full Docker Compose stack, reset the data with `pnpm demo:reset`, and recorded 11 end-to-end flows with video. The runs found these product bugs. Each one was fixed and has a test.

| ID | What was wrong | Fix |
|---|---|---|
| C1 | The admin live map never showed `LocationUpdated`, because the web client did not unpack the `batch` frame. | The client now splits batch frames. |
| I1 | A driver's GPS stopped after accepting an order, because the hook lived on the Dashboard page. | The hook runs in `DriverLayout`. |
| I2 | A bot stayed stuck after its order was put back in the queue. | The bot resets after a requeue. |
| I5 | A bot that failed to log in was counted as running. | Failed logins are retried. Logins are paced under the auth rate limit, and the Compose limit was raised. |
| I3 | Seed data still contained half-finished orders. | The seed marks legacy orders as finished, and the regenerated JSON files were committed. |
| I4 | A failed job with no city was dropped by dispatch. | Dispatch now fails city-less jobs on purpose. |
| I6 | `GET /delivery/order/:id` could be read by anyone logged in. | Only the order's customer, its driver and admins can read it. |
| CORS on port 80 | The web container on port 80 was blocked by the gateway. | The gateway allows that origin by default. |
| Non-UUID ids | The driver-status endpoint answered 500 for an id that is not a UUID. | It answers 400. |
| Speed baseline | A driver who came back online looked like a teleport, and the first ping was dropped. | Going online clears the speed baseline. |
| 4403 | A customer or driver asking for a city channel got a wrong close code, or was not refused at all. | The realtime gateway closes with 4403. |
| `COD_PENDING` | Restaurants did not see the Accept button for cash orders. | The button shows for `COD_PENDING`. |
| Rides | A customer could not cancel a ride while searching or after assignment. | Customers can cancel in both states. |
| Live map test id | `data-testid="live-map"` never reached the DOM, because the map component dropped `data-*` props. | The id sits on a real DOM element. |

Some failures were wrong tests, not wrong products. We fixed the tests and left the code alone. Always check which side is wrong before editing:

- a driver was still BUSY because an earlier test abandoned a trip;
- two tests teleported a driver between cities;
- a dispatch heartbeat stayed alive for 3 seconds after the instance was killed;
- `compose stop order-service` also stopped chat-review, which shares its container;
- the peak test waited less than the 120 s expiry of its 150 orders;
- test 14b sent a ping that jumped 2 km in a few milliseconds, and test 14c asked for a city channel as a customer.


## 6.3 Known limits we did not close

- Payment by card and wallet still goes through the simulated gateway. VNPay is not done (Task 14).
- Findings M1 to M5, M7 and M8 of the branch review (`docs/superpowers/plans/2026-12-09-branch-review.md`) are open. Only M6 was fixed.
- A dish added by a restaurant has no row in `inventory_stock`, so an order for it becomes FAILED. There is no page or API to add stock. Only `pnpm demo:reset` refills 1,000 portions per dish.
- Adding a new dish with the demo data returns 400, because the category and restaurant ids are not valid UUIDs.
- A correctly signed webhook that points to a payment that does not exist is accepted with 200, and the worker retries it every second without a limit.
- The last full run of the API suite had two failing tests (11a and 12). After the fixes, tests 09 to 14 passed again, but there is no single full run after the last fix.
- The cloud sandbox could not push to GitHub, so the e2e evidence workflow has not run on Actions. Its map screenshots have no tiles, because the sandbox blocks the tile server.

## 6.4 If we started again

1. Write the order-state ownership rule on day one. "Only order-service writes order state, everyone else calls an internal API with a token" removed a whole class of bugs. We learned it from the prototype's security review. It should have been an ADR in M2.
2. Design the seed data and the bots with the schema. Several integration bugs (I2, I3, I5) came from bots and seed data that did not match the real accounts and states. A generator that writes the JSON and the SQL together, from the start, would have saved a day.
3. Test in the browser early. C1, I1, the `COD_PENDING` button and the map test id were all web bugs that API tests cannot see. Playwright flows with video should start with the first screen.
4. Split the database earlier (R7). Only `chat_review` has its own schema. Doing the split while the services were still small would have been cheap. Doing it now touches every service.
5. Measure before declaring. We wrote QA targets in M1 and only measured them in M4. A small load script in M2 would have shown limits such as the per-IP auth limit while we could still change the design.
