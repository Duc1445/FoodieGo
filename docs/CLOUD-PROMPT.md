# Prompt for the cloud session (feat/v2-update)

Continue the FoodieGo v2 integration on branch feat/v2-update. Push commits to origin feat/v2-update only. Never push to or commit on `real`. Never edit .pptx/.docx. Conventional commits, lowercase subject, no Co-Authored-By or AI mention. Do not skip git hooks.

## Target order flow (user decision, like ShopeeFood/Grab)
- States: CREATED → SEARCHING_DRIVER → ASSIGNED → PICKED_UP → DELIVERED, plus CANCELLED, FAILED (source: packages/platform-sdk/src/order-status.js).
- Checkout → ReserveInventoryCommand → InventoryReserved → PaymentRequested → PaymentAuthorized: order STAYS CREATED with paymentStatus AUTHORIZED, waiting for the restaurant.
- POST /orders/:id/merchant-accept (merchant of the restaurant via user_restaurants, or admin): sets merchant_accepted_at, CREATED → SEARCHING_DRIVER, enqueue dispatch.
- POST /orders/:id/merchant-reject: → CANCELLED + RefundPaymentCommand + ReleaseInventoryCommand.
- Customer cancel (web: PATCH /orders/:id/status {status:'CANCELLED'}) only while CREATED and merchant_accepted_at IS NULL, else 409 MERCHANT_ALREADY_ACCEPTED.
- ReservationFailed / PaymentFailed → CREATED → FAILED (SYSTEM only) + release.
- reconcile(orderId) after every handler: dead order with AUTHORIZED payment → refund; RESERVED stock → release; never dispatch CREATED orders.
- Driver: /delivery/:id/accept, status picked_up, delivered → ASSIGNED / PICKED_UP / DELIVERED.
- R9: delivery must not swallow changeOrderStatus errors (log + metrics counter).
- Payment webhook: HMAC over `${webhookId}.${timestampSec}.${rawBody}`, crypto.timingSafeEqual, 300 s window, replay → 409 REPLAYED_WEBHOOK, forged/stale → 401, no state change.
- order-service GET /internal/orders/:id (x-internal-token, timingSafeEqual) → {orderId, status, customerId, driverId, restaurantId, merchantUserIds, merchantAcceptedAt}.

## Tasks, in order
1. M2 (backend saga) was stopped just before its live check: merchant-accept gating, merchant-reject, customer-cancel rule and delivery state mapping may be partial. Read apps/order-service (routes, order.service.js, workers/consumer.worker.js, delivery.service.js), inventory-service, payment-service and migration 018; finish per the flow above, with tests.
2. Gateway fixes (apps/gateway): 401 if a valid token lacks user id or a known role; one path normalizer (lowercase, strip trailing slash) shared by the public-route check and the webhook raw-body skip; chat upstream 5xx → 503 {code:'CHAT_DEGRADED'} counted as breaker failure; hook option names matching the installed http-proxy-middleware major version. Tests.
3. chat-review-service fixes: decodeURIComponent URIError → 400; (order.merchantUserIds ?? []); migration 019 gen_random_uuid() (or CREATE EXTENSION IF NOT EXISTS "uuid-ossp") + CHECK (char_length(comment) <= 2000); Dockerfile USER node. Tests.
4. Web (apps/web): merchant "Nhận đơn"/"Từ chối" (data-testid merchant-accept / merchant-reject) for CREATED orders with payment AUTHORIZED; customer cancel only while CREATED and not accepted; driver only sees SEARCHING_DRIVER offers. Build + tests pass.
5. `pnpm -r build` and all package/app tests green. If Docker is available: `docker compose up -d --build` (skip prometheus/grafana), `pnpm demo:reset`, run tests/e2e/api/*.test.mjs; otherwise say so.
6. Small commits, push to origin feat/v2-update. Write docs/v2-integration-status.md (Vietnamese): done items, test commands + real results, what is not verified live, R1–R10 status (R7, R10 = "chỉ có trên thiết kế").
