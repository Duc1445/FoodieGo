# GoFood v2 e2e evidence (2026-12-09)

Every flow ran on the real stack with Playwright (video, trace and named full-page screenshots).

| Flow | Result | Duration | Video | Trace | Screenshots |
|---|---|---|---|---|---|
| 01-food-cash-order | PASS | 39 s | [video-driver.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/01-food-cash-order__video-driver.webm)<br>[video-merchant.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/01-food-cash-order__video-merchant.webm)<br>[video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/01-food-cash-order__video.webm) | [trace-driver.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace-merchant.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 18 |
| 02-ride-booking | PASS | 33 s | [video-driver.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/02-ride-booking__video-driver.webm)<br>[video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/02-ride-booking__video.webm) | [trace-driver.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 14 |
| 03-offer-decline-expire | PASS | 30 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/03-offer-decline-expire__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 7 |
| 04-admin-live-map-bots | PASS | 134 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/04-admin-live-map-bots__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 6 |
| 05-surge-peak | PASS | 191 s | [video-customer.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/05-surge-peak__video-customer.webm)<br>[video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/05-surge-peak__video.webm) | [trace-customer.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 5 |
| 06-hue-city | PASS | 24 s | [video-customer.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/06-hue-city__video-customer.webm)<br>[video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/06-hue-city__video.webm) | [trace-customer.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 7 |
| 07-dead-zone | PASS | 90 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/07-dead-zone__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 5 |
| 08-dispatcher-failover | PASS | 38 s | [video-grafana.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/08-dispatcher-failover__video-grafana.webm)<br>[video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/08-dispatcher-failover__video.webm) | [trace-grafana.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip)<br>[trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 7 |
| 09-stuck-order-resolve | PASS | 41 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/09-stuck-order-resolve__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 4 |
| 10-authz | PASS | 13 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/10-authz__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 1 |
| 11-grafana-dashboard | PASS | 36 s | [video.webm](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/11-grafana-dashboard__video.webm) | [trace.zip](https://github.com/Duc1445/FoodieGo/releases/download/e2e-evidence-2026-12-09/evidence.zip) | 2 |

Videos open straight from the links above (GitHub Release `e2e-evidence-2026-12-09`). Traces are inside `evidence.zip` on the same Release (download it, then `npx playwright show-trace <trace.zip>`).

Open the Playwright HTML report: `playwright-report/index.html`. Trace files open with `npx playwright show-trace <trace.zip>`.

## How this evidence was produced

- Stack: `docker compose` (all services except sonarqube), `pnpm demo:reset` before every flow (the fixture re-seeds Postgres, flushes the dispatch keys in Redis and restarts driver-bot), one Playwright spec per flow in `tests/e2e/evidence/`, one worker, headless Chromium, 1366x800.
- Every browser context ("actor": customer, merchant, driver, admin, grafana) is recorded separately: `video.webm` is the first actor (`main`), the others are `video-<actor>.webm`, with matching `trace*.zip` (open with `npx playwright show-trace`). Screenshots are full-page and numbered in the order they were taken (`NN-[actor-]step.png`).
- **Map tiles and food photos are blank/grey in the screenshots.** The sandbox that ran the suite has no route to openstreetmap.org, picsum.photos or unsplash.com, so the specs abort those requests. Markers, polylines and bot dots are real and drawn on the grey background.
- Prices show as `$450.00` on the order pages: that is the existing web formatting for these pages, not something this run changed.
- The sandbox cannot build `apk` / `npm` layers without a proxy, so the images were built from patched copies of the Dockerfiles (same sources, base image with the proxy CA, `network: host`). This only changes how the images were built, not the code inside them. The web bundle was rebuilt the same way and copied into the running nginx container (`docker cp`) after Docker Hub rate-limited a rebuild.
- Flow 9 accelerates time: after the driver picks up, the spec rewrites `phaseAtMs` of the driver hash in Redis to 61 minutes ago. The real `sweepStuck` pass in dispatch-service then flags the order and publishes `OrderStuck`; nothing else is faked.
- Flow 7 simulates the dead zone of a human driver by not sending anything for 45 s and then POSTing a 15-point batch. For bots it uses the admin "Vùng mất sóng" button (20 bots, 45 s).
- Flow 8 sets `restart=no` on dispatch-1 for the duration of the flow, so the dashboard can show it dead; it is started again afterwards.
- Flow 10 renders the real gateway responses in a table. Rows are green when the status matches the expected code.

## 01-food-cash-order

flow 1: cash food order end to end with live map, chat and restaurant review

Result: **passed**

- [01-restaurant-menu.png](01-food-cash-order/01-restaurant-menu.png)
- [02-cart.png](01-food-cash-order/02-cart.png)
- [03-checkout-cash.png](01-food-cash-order/03-checkout-cash.png)
- [04-order-created.png](01-food-cash-order/04-order-created.png)
- [05-merchant-merchant-order.png](01-food-cash-order/05-merchant-merchant-order.png)
- [06-merchant-merchant-accepted.png](01-food-cash-order/06-merchant-merchant-accepted.png)
- [07-searching-driver.png](01-food-cash-order/07-searching-driver.png)
- [08-driver-offer-modal-countdown.png](01-food-cash-order/08-driver-offer-modal-countdown.png)
- [09-driver-accepted-active-deliveries.png](01-food-cash-order/09-driver-accepted-active-deliveries.png)
- [10-assigned-live-map-start.png](01-food-cash-order/10-assigned-live-map-start.png)
- [11-live-map-driver-moving.png](01-food-cash-order/11-live-map-driver-moving.png)
- [12-driver-picked-up.png](01-food-cash-order/12-driver-picked-up.png)
- [13-chat-customer-message.png](01-food-cash-order/13-chat-customer-message.png)
- [14-driver-chat-driver-reply.png](01-food-cash-order/14-driver-chat-driver-reply.png)
- [15-driver-delivered.png](01-food-cash-order/15-driver-delivered.png)
- [16-delivered-order-page.png](01-food-cash-order/16-delivered-order-page.png)
- [17-review-form.png](01-food-cash-order/17-review-form.png)
- [18-review-posted.png](01-food-cash-order/18-review-posted.png)

## 02-ride-booking

flow 2: ride booking, offer modal, trip, driver review and a customer cancel

Result: **passed**

- [01-pickup-selected.png](02-ride-booking/01-pickup-selected.png)
- [02-quote.png](02-ride-booking/02-quote.png)
- [03-driver-driver-online.png](02-ride-booking/03-driver-driver-online.png)
- [04-booked-searching.png](02-ride-booking/04-booked-searching.png)
- [05-driver-offer-modal-countdown.png](02-ride-booking/05-driver-offer-modal-countdown.png)
- [06-driver-assigned.png](02-ride-booking/06-driver-assigned.png)
- [07-driver-rider-picked-up.png](02-ride-booking/07-driver-rider-picked-up.png)
- [08-on-trip.png](02-ride-booking/08-on-trip.png)
- [09-driver-dropped-off.png](02-ride-booking/09-driver-dropped-off.png)
- [10-trip-finished.png](02-ride-booking/10-trip-finished.png)
- [11-driver-review-form.png](02-ride-booking/11-driver-review-form.png)
- [12-driver-review-posted.png](02-ride-booking/12-driver-review-posted.png)
- [13-second-ride-searching.png](02-ride-booking/13-second-ride-searching.png)
- [14-second-ride-cancelled.png](02-ride-booking/14-second-ride-cancelled.png)

## 03-offer-decline-expire

flow 3: decline and expiry both move the offer to the next driver

Result: **passed**

- [01-driver1-online.png](03-offer-decline-expire/01-driver1-online.png)
- [02-offer-1-modal.png](03-offer-decline-expire/02-offer-1-modal.png)
- [03-offer-1-declined.png](03-offer-decline-expire/03-offer-1-declined.png)
- [04-offer-1-moved-to-driver2.png](03-offer-decline-expire/04-offer-1-moved-to-driver2.png)
- [05-offer-2-countdown-start.png](03-offer-decline-expire/05-offer-2-countdown-start.png)
- [06-offer-2-expired-modal-gone.png](03-offer-decline-expire/06-offer-2-expired-modal-gone.png)
- [07-offer-2-assigned-to-next-driver.png](03-offer-decline-expire/07-offer-2-assigned-to-next-driver.png)

## 04-admin-live-map-bots

flow 4: live map with 300 bots driving on OSM roads

Result: **passed**

- driver counter at t0: Tài xế: 263; online bots via API: 263

- [01-live-map-empty.png](04-admin-live-map-bots/01-live-map-empty.png)
- [02-bots-300-requested.png](04-admin-live-map-bots/02-bots-300-requested.png)
- [03-bots-ramping-up.png](04-admin-live-map-bots/03-bots-ramping-up.png)
- [04-bots-on-the-map-t0.png](04-admin-live-map-bots/04-bots-on-the-map-t0.png)
- [05-bots-on-the-map-t20s-markers-moved.png](04-admin-live-map-bots/05-bots-on-the-map-t20s-markers-moved.png)
- [06-bots-on-the-map-t20s-final.png](04-admin-live-map-bots/06-bots-on-the-map-t20s-final.png)

## 05-surge-peak

flow 5: peak hour surge visible to the customer, then back to 1.0

Result: **passed**

- admin surge text after peak: Tăng giá: x2.50

- [01-surge-before-x1.00.png](05-surge-peak/01-surge-before-x1.00.png)
- [02-surge-peak-raised.png](05-surge-peak/02-surge-peak-raised.png)
- [03-customer-quote-with-surge-badge.png](05-surge-peak/03-customer-quote-with-surge-badge.png)
- [04-surge-back-to-x1.00.png](05-surge-peak/04-surge-back-to-x1.00.png)
- [05-customer-customer-after-peak-end.png](05-surge-peak/05-customer-customer-after-peak-end.png)

## 06-hue-city

flow 6: Hue enabled, city switch, ride booked and delivered in Hue

Result: **passed**

- order f57d76fa-9dba-4447-9233-76140822180f cityId=hue

- [01-live-map-danang.png](06-hue-city/01-live-map-danang.png)
- [02-city-switched-to-hue.png](06-hue-city/02-city-switched-to-hue.png)
- [03-hue-driver-online.png](06-hue-city/03-hue-driver-online.png)
- [04-customer-hue-ride-searching.png](06-hue-city/04-customer-hue-ride-searching.png)
- [05-customer-hue-ride-assigned.png](06-hue-city/05-customer-hue-ride-assigned.png)
- [06-customer-hue-ride-delivered.png](06-hue-city/06-customer-hue-ride-delivered.png)
- [07-hue-admin-after.png](06-hue-city/07-hue-admin-after.png)

## 07-dead-zone

flow 7: dead zone 45 s then offline replay, trip stays alive

Result: **passed**

- order status during silence: PICKED_UP
- offline replay batch status: 202

- [01-before-dead-zone.png](07-dead-zone/01-before-dead-zone.png)
- [02-dead-zone-triggered-20-bots-45s.png](07-dead-zone/02-dead-zone-triggered-20-bots-45s.png)
- [03-during-dead-zone-grey-markers.png](07-dead-zone/03-during-dead-zone-grey-markers.png)
- [04-after-replay-markers-back.png](07-dead-zone/04-after-replay-markers-back.png)
- [05-trip-still-alive-delivered.png](07-dead-zone/05-trip-still-alive-delivered.png)

## 08-dispatcher-failover

flow 8: kill dispatch-1, dispatch-2 takes over and the order is still assigned

Result: **passed**

- order ab4e93d0-18f1-43cf-8407-7043aa7e2552 ASSIGNED while dispatch-1 was down

- [01-both-dispatchers-alive.png](08-dispatcher-failover/01-both-dispatchers-alive.png)
- [02-kill-dispatch-1-clicked.png](08-dispatcher-failover/02-kill-dispatch-1-clicked.png)
- [03-dispatch-1-dead-dispatch-2-alive.png](08-dispatcher-failover/03-dispatch-1-dead-dispatch-2-alive.png)
- [04-order-assigned-by-dispatch-2.png](08-dispatcher-failover/04-order-assigned-by-dispatch-2.png)
- [05-grafana-grafana-dispatch-reclaims-panel.png](08-dispatcher-failover/05-grafana-grafana-dispatch-reclaims-panel.png)
- [06-grafana-grafana-dispatcher-health-panel.png](08-dispatcher-failover/06-grafana-grafana-dispatcher-health-panel.png)
- [07-dispatch-1-restarted.png](08-dispatcher-failover/07-dispatch-1-restarted.png)

## 09-stuck-order-resolve

flow 9: stuck PICKED_UP orders handled with the two admin buttons

Result: **passed**

- time acceleration: HSET gf:drv:<driver> phaseAtMs <now-61min>, then the real sweepStuck pass flags the order (every 30 s)

- [01-stuck-panel-two-orders.png](09-stuck-order-resolve/01-stuck-panel-two-orders.png)
- [02-first-order-marked-delivered.png](09-stuck-order-resolve/02-first-order-marked-delivered.png)
- [03-second-order-cancelled-with-reason.png](09-stuck-order-resolve/03-second-order-cancelled-with-reason.png)
- [04-admin-order-detail-cancelled.png](09-stuck-order-resolve/04-admin-order-detail-cancelled.png)

## 10-authz

flow 10: 401 / 403 matrix rendered from real gateway responses

Result: **passed**

- 401 No token: GET /orders
- 401 Garbage token: GET /orders
- 403 Customer: admin demo bots
- 403 Driver: admin live snapshot
- 403 Customer: go online as a driver
- 403 Other customer: read someone else's delivery (PII)
- 403 Other driver: read the delivery of another driver
- 403 Other driver: mark someone else's order PICKED_UP
- 403 Customer: driver-status on a ride
- 403 Other customer: cancel someone else's order
- 403 Customer: resolve stuck order (admin only)
- 404 Internal API from the public gateway
- 200 OK control: assigned driver reads own delivery
- 200 OK control: admin reads the live snapshot

- [01-authz-matrix.png](10-authz/01-authz-matrix.png)

## 11-grafana-dashboard

flow 11: Grafana GoFood Live dashboard full screen

Result: **passed**

- [01-gofood-live-kiosk.png](11-grafana-dashboard/01-gofood-live-kiosk.png)
- [02-gofood-live-with-header.png](11-grafana-dashboard/02-gofood-live-with-header.png)
