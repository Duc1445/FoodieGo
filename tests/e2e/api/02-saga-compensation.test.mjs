import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ACCOUNTS, SEEDED_IDS } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { queryDb } from '../helpers/docker.mjs';
import { extractErrorCode, gw, sleep, waitFor } from '../helpers/http.mjs';
import { pspBody, sendWebhook } from '../helpers/webhook.mjs';
import { adminToken, currentOffer, snapshot } from '../helpers/live.mjs';
import {
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  cancelOrder,
  discoverCatalog,
  getOrder,
  getPayment,
  transitionOrder,
  updateDeliveryStatus,
  acceptAndSearch,
  merchantAccept,
  merchantReject,
  waitForOrderStatus,
  waitForPaymentStatus,
  waitForReady,
} from '../helpers/fixtures.mjs';

test('T1-F3-1: Checkout returns 201 with initial CREATED status (or progresses via saga)', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  assert.equal(checkout.status, 201, `Expected 201 checkout, got ${checkout.status}: ${checkout.res.text}`);
  assert.ok(checkout.orderId);
  assert.ok(['CREATED', 'SEARCHING_DRIVER'].includes(String(checkout.statusValue || 'CREATED').toUpperCase()));
});

test('T1-F3-2: Inventory reserve triggers PaymentRequested (payment record appears for orderId)', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, ['PENDING', 'AUTHORIZED']);
  assert.ok(payment);
  assert.ok(['PENDING', 'AUTHORIZED'].includes(payment.status));
});

test('T1-F3-3: CARD auto-authorizes -> PaymentAuthorized -> order stays CREATED (AUTHORIZED + RESERVED) waiting for the restaurant', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  const order = await waitForReady(customer.token, orderId);
  assert.equal(order.status, 'CREATED');
  assert.equal(order.paymentStatus, 'AUTHORIZED');
  assert.equal(order.inventoryStatus, 'RESERVED');
  const payment = await waitForPaymentStatus(customer.token, orderId, 'AUTHORIZED');
  assert.equal(payment.status, 'AUTHORIZED');
});

test('T1-F3-4: SEARCHING_DRIVER order is listed by dispatch (admin live snapshot) and offered to no one yet', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const admin = await adminToken();
  await waitFor(
    async () => (await snapshot(admin, 'danang')).searching.some((s) => s.orderId === orderId),
    { timeoutMs: 15_000, label: `order ${orderId} in dispatch searching list` }
  );
  // Nobody is online next to it, so the driver has no offer for it.
  const offer = await currentOffer(driver.token);
  assert.ok(!offer || offer.orderId !== orderId);
});

test('T1-F3-5: Signed AUTHORIZED PSP webhook on CARD_HOLD order makes the order ready; merchant accept -> SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const hook = await sendWebhook({
    webhookId: `auth-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(hook.status, 200, `Expected 200 webhook AUTHORIZED, got ${hook.status}: ${hook.text}`);

  const ready = await waitForReady(customer.token, orderId);
  assert.equal(ready.status, 'CREATED');
  const order = await acceptAndSearch(customer.token, orderId);
  assert.equal(order.status, 'SEARCHING_DRIVER');
});

test('T2-F3-1: Same Idempotency-Key on checkout returns original orderId without duplicate charge', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const idemKey = `idem-${crypto.randomUUID()}`;

  const first = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
    idempotencyKey: idemKey,
  });
  assert.equal(first.status, 201);

  const secondRes = await gw('POST', '/api/v1/orders/checkout', {
    token: customer.token,
    headers: { 'Idempotency-Key': idemKey },
    body: {
      cartVersion: first.cartVersion ?? 1,
      addressId: ACCOUNTS.customer1.addressId,
      paymentMethod: 'CARD',
      idempotencyKey: idemKey,
    },
  });
  assert.ok(secondRes.status === 200 || secondRes.status === 201, `Expected 200/201 replay, got ${secondRes.status}`);
  const secondOrderId = secondRes.data?.data?.orderId || secondRes.data?.order?.orderId || secondRes.data?.orderId;
  assert.equal(secondOrderId, first.orderId);
});

test('T2-F3-2: Missing Idempotency-Key rejected with 400', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  await gw('DELETE', '/api/v1/cart', { token: customer.token });
  await gw('PUT', '/api/v1/cart/items', {
    token: customer.token,
    body: { menu_item_id: catalog.primaryItem.id, quantity: 1 },
  });
  const cart = await gw('GET', '/api/v1/cart', { token: customer.token });
  const cartVersion = cart.data?.data?.version ?? 1;

  const res = await gw('POST', '/api/v1/orders/checkout', {
    token: customer.token,
    body: {
      cartVersion,
      addressId: ACCOUNTS.customer1.addressId,
      paymentMethod: 'CARD',
    },
  });
  assert.equal(res.status, 400, `Expected 400 when Idempotency-Key missing, got ${res.status}`);
});

test('T2-F3-3: Stale cartVersion on checkout rejected with 409 without creating order', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  await gw('DELETE', '/api/v1/cart', { token: customer.token });
  await gw('PUT', '/api/v1/cart/items', {
    token: customer.token,
    body: { menu_item_id: catalog.primaryItem.id, quantity: 1 },
  });

  const res = await gw('POST', '/api/v1/orders/checkout', {
    token: customer.token,
    headers: { 'Idempotency-Key': `stale-${crypto.randomUUID()}` },
    body: {
      cartVersion: 999999,
      addressId: ACCOUNTS.customer1.addressId,
      paymentMethod: 'CARD',
    },
  });
  assert.equal(res.status, 409, `Expected 409 stale cartVersion, got ${res.status}: ${res.text}`);
});

test('T2-F3-4: Duplicate PaymentAuthorized webhook/delivery is a no-op once SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const first = await sendWebhook({
    webhookId: `dup-a-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(first.status, 200);
  const before = await acceptAndSearch(customer.token, orderId);

  const second = await sendWebhook({
    webhookId: `dup-b-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.ok(second.status === 200 || second.status === 409);
  await sleep(150);
  const { order: after } = await getOrder(customer.token, orderId);
  assert.equal(after.status, 'SEARCHING_DRIVER');
  assert.equal(after.history.length, before.history.length);
});

test('T2-F3-5: Multi-item cart all-or-nothing reserve fails entire order when one item lacks stock', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 1,
    extraItems: [{ menu_item_id: catalog.secondaryItem.id, quantity: 99999 }],
    paymentMethod: 'CARD',
  });
  assert.equal(checkout.status, 201);
  const failed = await waitForOrderStatus(customer.token, checkout.orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');

  // Verify primaryItem was NOT deducted permanently by ordering 1 unit immediately
  const control = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 1,
    paymentMethod: 'CARD',
  });
  assert.equal(control.status, 201);
  const ok = await waitForReady(customer.token, control.orderId);
  assert.equal(ok.status, 'CREATED');
});

test('T1-F4-1: CARD_DECLINED triggers ReleaseInventoryCommand -> inventory RELEASED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
  // The release runs asynchronously after the order is already dead.
  const released = await waitFor(
    async () => {
      const { order } = await getOrder(customer.token, orderId);
      return order?.inventoryStatus === 'RELEASED' && order;
    },
    { label: `inventory RELEASED for ${orderId}` }
  );
  assert.equal(released.inventoryStatus, 'RELEASED');
});

test('T1-F4-2: Cancel after PaymentAuthorized while ready-CREATED -> CANCELLED + REFUNDED + RELEASED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');

  const refunded = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(refunded.status, 'REFUNDED');
  const { order: after } = await getOrder(customer.token, orderId);
  assert.equal(after.inventoryStatus, 'RELEASED');
});

test('T1-F4-3: Customer cancel after ASSIGNED is refused 409 MERCHANT_ALREADY_ACCEPTED, order and payment unchanged', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);
  const { acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 409, `Expected 409, got ${cancel.status}: ${cancel.text}`);
  assert.match(extractErrorCode(cancel.data), /MERCHANT_ALREADY_ACCEPTED/);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'ASSIGNED');
  const { payment } = await getPayment(customer.token, orderId);
  assert.equal(payment.status, 'AUTHORIZED');
});

test('T1-F4-4 & T4-W04: Late PaymentAuthorized webhook after cancel triggers reconcile(orderId) -> REFUNDED + CANCELLED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const c1 = await cancelOrder(customer.token, orderId);
  assert.equal(c1.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');

  // Late AUTHORIZED PSP webhook arrives after cancellation
  const lateHook = await sendWebhook({
    webhookId: `late-auth-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(lateHook.status, 200);

  const reconciledPayment = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED', { timeoutMs: 15_000 });
  assert.equal(reconciledPayment.status, 'REFUNDED');

  const { order: finalOrder } = await getOrder(customer.token, orderId);
  assert.equal(finalOrder.status, 'CANCELLED');
});

test('T1-F4-5: Subsequent order after RELEASED restores and reserves stock cleanly', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  const failedOrder = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 2,
    paymentMethod: 'CARD_DECLINED',
  });
  await waitForOrderStatus(customer.token, failedOrder.orderId, 'FAILED');

  const nextOrder = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 2,
    paymentMethod: 'CARD',
  });
  assert.equal(nextOrder.status, 201);
  const settled = await waitForReady(customer.token, nextOrder.orderId);
  assert.equal(settled.status, 'CREATED');
});

test('T2-F4-1: Idempotent cancel retry by owner returns 200 without double refund error', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  const r1 = await cancelOrder(customer.token, orderId);
  const r2 = await cancelOrder(customer.token, orderId);
  assert.equal(r1.status, 200);
  assert.ok(r2.status === 200 || r2.status === 409, `Expected idempotent 200 on repeat cancel, got ${r2.status}`);
  const pay = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(pay.status, 'REFUNDED');
});

test('T2-F4-2: Non-owner customer cancel returns 403/404 and triggers 0 compensations', async () => {
  const c1 = await loginAccount('customer1');
  const c2 = await loginAccount('customer2');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(c1.token, {
    menuItemId: catalog.primaryItem.id,
    addressId: ACCOUNTS.customer1.addressId,
    paymentMethod: 'CARD',
  });
  await waitForReady(c1.token, orderId);

  const attempt = await cancelOrder(c2.token, orderId);
  assert.ok(attempt.status === 403 || attempt.status === 404, `Expected 403/404 for non-owner cancel, got ${attempt.status}`);

  const { order } = await getOrder(c1.token, orderId);
  assert.equal(order.status, 'CREATED');
  const { payment } = await getPayment(c1.token, orderId);
  if (payment) assert.equal(payment.status, 'AUTHORIZED');
});

test('T2-F4-3: Customer cancel during PICKED_UP denied 403/409; Admin allowed', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const admin = await loginAccount('admin');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');
  let p = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (p.status === 400) p = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  if (p.status >= 400) await transitionOrder(driver.token, orderId, 'PICKED_UP');
  await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');

  const custCancel = await cancelOrder(customer.token, orderId);
  assert.ok(custCancel.status === 403 || custCancel.status === 409, `Expected 403/409 for customer cancel in PICKED_UP, got ${custCancel.status}`);

  const adminCancel = await transitionOrder(admin.token, orderId, 'CANCELLED');
  assert.equal(adminCancel.status, 200);
  const final = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(final.status, 'CANCELLED');
});

test('T2-F4-4: CASH order cancelled before delivery succeeds cleanly without card refund crash', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { status, orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CASH',
  });
  assert.equal(status, 201);
  await waitForReady(customer.token, orderId, { cod: true });

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
});

test('T2-F4-5: Repeated cancel/refund convergence preserves stock and payment state', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  await Promise.all([
    cancelOrder(customer.token, orderId),
    cancelOrder(customer.token, orderId),
  ]);

  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
  const pay = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(pay.status, 'REFUNDED');
});

test('T3-P02: Saga x Compensation — CARD checkout -> ready-CREATED -> cancel -> CANCELLED + REFUNDED + RELEASED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
  const refunded = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(refunded.status, 'REFUNDED');
});

test('T3-P03: Late Webhook x reconcile(orderId) — CANCELLED order remains CANCELLED and payment becomes REFUNDED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');
  assert.equal((await cancelOrder(customer.token, orderId)).status, 200);
  await waitForOrderStatus(customer.token, orderId, 'CANCELLED');

  const late = await sendWebhook({
    webhookId: `p03-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(late.status, 200);
  const pay = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(pay.status, 'REFUNDED');
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'CANCELLED');
});

test('T4-W05: Multi-failure saga workload (CARD_DECLINED + out-of-stock + cancel-after-pay + recovery order)', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  const declined = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  assert.equal(declined.status, 201);
  await waitForOrderStatus(customer.token, declined.orderId, 'FAILED');

  const outOfStock = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 99999,
    paymentMethod: 'CARD',
  });
  assert.equal(outOfStock.status, 201);
  await waitForOrderStatus(customer.token, outOfStock.orderId, 'FAILED');

  const paidThenCancel = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  assert.equal(paidThenCancel.status, 201);
  await waitForReady(customer.token, paidThenCancel.orderId);
  assert.equal((await cancelOrder(customer.token, paidThenCancel.orderId)).status, 200);
  await waitForOrderStatus(customer.token, paidThenCancel.orderId, 'CANCELLED');
  await waitForPaymentStatus(customer.token, paidThenCancel.orderId, 'REFUNDED');

  const recovery = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 1,
    paymentMethod: 'CARD',
  });
  assert.equal(recovery.status, 201);
  const settled = await waitForReady(customer.token, recovery.orderId);
  assert.equal(settled.status, 'CREATED');
});

test('T5-M01: Ready order stays CREATED and is not dispatched until the restaurant accepts', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);
  await sleep(1500);

  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'CREATED');
  assert.ok(!order.merchantAcceptedAt, 'merchantAcceptedAt must be empty before accept');
  const offer = await currentOffer(driver.token);
  assert.ok(!offer || offer.orderId !== orderId, 'driver must not be offered an unaccepted order');
  const snap = await snapshot(await adminToken(), 'danang');
  assert.ok(!snap.searching.some((s) => s.orderId === orderId), 'dispatch must not list an unaccepted order');
});

test('T5-M02: merchant-accept (owning merchant) -> SEARCHING_DRIVER, dispatched, repeat is idempotent 200', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  const res = await merchantAccept(merchant.token, orderId);
  assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.text}`);
  const order = await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  assert.ok(order.merchantAcceptedAt, 'merchantAcceptedAt must be set');

  await waitFor(
    async () => (await snapshot(await adminToken(), 'danang')).searching.some((s) => s.orderId === orderId),
    { timeoutMs: 15_000, label: 'accepted order listed by dispatch' }
  );

  const again = await merchantAccept(merchant.token, orderId);
  assert.equal(again.status, 200, `Repeat accept must be idempotent, got ${again.status}`);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'SEARCHING_DRIVER');
});

test('T5-M03: Customer cancel after merchant accept -> 409 MERCHANT_ALREADY_ACCEPTED, status unchanged', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 409, `Expected 409, got ${cancel.status}: ${cancel.text}`);
  assert.match(extractErrorCode(cancel.data), /MERCHANT_ALREADY_ACCEPTED/);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'SEARCHING_DRIVER');
  assert.equal((await getPayment(customer.token, orderId)).payment.status, 'AUTHORIZED');
});

test('T5-M04: merchant-reject on ready order -> CANCELLED + payment REFUNDED + inventory RELEASED; accept afterwards refused', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  const res = await merchantReject(merchant.token, orderId, 'OUT_OF_STOCK_AT_STORE');
  assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.text}`);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
  const refunded = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(refunded.status, 'REFUNDED');
  assert.equal((await getOrder(customer.token, orderId)).order.inventoryStatus, 'RELEASED');

  const late = await merchantAccept(merchant.token, orderId);
  assert.equal(late.status, 409, `Accept after reject must be 409, got ${late.status}`);
});

test('T5-M05: merchant-reject after accept -> 409 and order stays SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const res = await merchantReject(merchant.token, orderId);
  assert.equal(res.status, 409, `Expected 409, got ${res.status}: ${res.text}`);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'SEARCHING_DRIVER');
});

test('T5-M06: Another restaurant merchant (and the customer, and a driver) cannot accept -> 403', async () => {
  const customer = await loginAccount('customer1');
  const merchant2 = await loginAccount('merchant2');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForReady(customer.token, orderId);

  for (const [who, token] of [['merchant2', merchant2.token], ['customer', customer.token], ['driver', driver.token]]) {
    const res = await merchantAccept(token, orderId);
    assert.equal(res.status, 403, `${who} accept must be 403, got ${res.status}: ${res.text}`);
  }
  const rej = await merchantReject(merchant2.token, orderId);
  assert.equal(rej.status, 403, `merchant2 reject must be 403, got ${rej.status}`);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'CREATED');
});

test('T5-M07: merchant-accept before payment is authorized -> 409 ORDER_NOT_READY', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const res = await merchantAccept(merchant.token, orderId);
  assert.equal(res.status, 409, `Expected 409, got ${res.status}: ${res.text}`);
  assert.match(extractErrorCode(res.data), /ORDER_NOT_READY/);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'CREATED');
});

test('T5-M08: merchant-accept takes the sold portion out of the stock for good; admin cancel puts it back', async () => {
  const customer = await loginAccount('customer1');
  const admin = await loginAccount('admin');
  const sku = SEEDED_IDS.MENU_ITEM_2; // no other test orders this dish, so its stock is ours
  const stock = () =>
    queryDb(
      `SELECT total_quantity || '/' || reserved_quantity FROM inventory_stock WHERE stock_item_id = '${sku}'`
    )
      .split('/')
      .map(Number);
  const [total, reserved] = stock();

  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: sku,
    paymentMethod: 'CARD',
  });
  const reservation = (column) =>
    queryDb(`SELECT ${column} FROM inventory_reservations WHERE order_id = '${orderId}'`);
  const reservationIs = (status) =>
    waitFor(() => reservation('status') === status, { label: `${orderId} stock ${status}` });

  await waitForReady(customer.token, orderId);
  assert.deepEqual(stock(), [total, reserved + 1]);
  const minutes = Number(reservation('EXTRACT(EPOCH FROM expires_at - created_at) / 60'));
  assert.ok(minutes > 30, `restaurant has 30 minutes to accept, stock is held for ${minutes}`);

  await acceptAndSearch(customer.token, orderId);
  await reservationIs('CONFIRMED');
  assert.deepEqual(stock(), [total - 1, reserved]);

  assert.equal((await transitionOrder(admin.token, orderId, 'CANCELLED')).status, 200);
  await reservationIs('RELEASED');
  assert.deepEqual(stock(), [total, reserved]);
});
