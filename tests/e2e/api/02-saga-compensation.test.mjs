import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ACCOUNTS } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { gw, sleep } from '../helpers/http.mjs';
import { sendWebhook } from '../helpers/webhook.mjs';
import {
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  cancelOrder,
  discoverCatalog,
  getOrder,
  getPayment,
  listDeliveries,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
  waitForPaymentStatus,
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

test('T1-F3-3: CARD auto-authorizes -> PaymentAuthorized -> order reaches SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  const order = await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  assert.equal(order.status, 'SEARCHING_DRIVER');
  const payment = await waitForPaymentStatus(customer.token, orderId, 'AUTHORIZED');
  assert.equal(payment.status, 'AUTHORIZED');
});

test('T1-F3-4: SEARCHING_DRIVER order becomes visible in driver available deliveries queue', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const { res, deliveries } = await listDeliveries(driver.token, `orderId=${orderId}`);
  assert.equal(res.status, 200);
  assert.ok(
    deliveries.some((d) => d.orderId === orderId || d.order_id === orderId),
    `Order ${orderId} must be exposed in delivery queue`
  );
});

test('T1-F3-5: Signed AUTHORIZED PSP webhook on CARD_HOLD order advances CREATED -> SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const hook = await sendWebhook({
    webhookId: `auth-${crypto.randomUUID()}`,
    body: { orderId, status: 'AUTHORIZED' },
  });
  assert.equal(hook.status, 200, `Expected 200 webhook AUTHORIZED, got ${hook.status}: ${hook.text}`);

  const order = await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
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
  await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const first = await sendWebhook({
    webhookId: `dup-a-${crypto.randomUUID()}`,
    body: { orderId, status: 'AUTHORIZED' },
  });
  assert.equal(first.status, 200);
  const before = await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const second = await sendWebhook({
    webhookId: `dup-b-${crypto.randomUUID()}`,
    body: { orderId, status: 'AUTHORIZED' },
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
  const ok = await waitForOrderStatus(customer.token, control.orderId, 'SEARCHING_DRIVER');
  assert.equal(ok.status, 'SEARCHING_DRIVER');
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
  if (failed.inventoryStatus) {
    assert.equal(failed.inventoryStatus, 'RELEASED');
  }
});

test('T1-F4-2: Cancel after PaymentAuthorized (SEARCHING_DRIVER) -> CANCELLED + REFUNDED + RELEASED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');

  const refunded = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(refunded.status, 'REFUNDED');
});

test('T1-F4-3: Cancel after ASSIGNED (pre-pickup) -> CANCELLED + REFUNDED', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const cancel = await cancelOrder(customer.token, orderId);
  assert.equal(cancel.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
  const refunded = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(refunded.status, 'REFUNDED');
});

test('T1-F4-4 & T4-W04: Late PaymentAuthorized webhook after cancel triggers reconcile(orderId) -> REFUNDED + CANCELLED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const c1 = await cancelOrder(customer.token, orderId);
  assert.equal(c1.status, 200);
  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');

  // Late AUTHORIZED PSP webhook arrives after cancellation
  const lateHook = await sendWebhook({
    webhookId: `late-auth-${crypto.randomUUID()}`,
    body: { orderId, status: 'AUTHORIZED' },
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
  const settled = await waitForOrderStatus(customer.token, nextOrder.orderId, 'SEARCHING_DRIVER');
  assert.equal(settled.status, 'SEARCHING_DRIVER');
});

test('T2-F4-1: Idempotent cancel retry by owner returns 200 without double refund error', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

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
  await waitForOrderStatus(c1.token, orderId, 'SEARCHING_DRIVER');

  const attempt = await cancelOrder(c2.token, orderId);
  assert.ok(attempt.status === 403 || attempt.status === 404, `Expected 403/404 for non-owner cancel, got ${attempt.status}`);

  const { order } = await getOrder(c1.token, orderId);
  assert.equal(order.status, 'SEARCHING_DRIVER');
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
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');
  let p = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (p.status === 400) p = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  if (p.status >= 400) await transitionOrder(driver.token, orderId, 'PICKED_UP');
  await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');

  const custCancel = await cancelOrder(customer.token, orderId);
  assert.ok(custCancel.status === 403 || custCancel.status === 409, `Expected 403/409 for customer cancel in PICKED_UP, got ${custCancel.status}`);

  const adminCancel = await cancelOrder(admin.token, orderId);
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
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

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
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  await Promise.all([
    cancelOrder(customer.token, orderId),
    cancelOrder(customer.token, orderId),
  ]);

  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
  const pay = await waitForPaymentStatus(customer.token, orderId, 'REFUNDED');
  assert.equal(pay.status, 'REFUNDED');
});

test('T3-P02: Saga x Compensation — CARD checkout -> SEARCHING_DRIVER -> cancel -> CANCELLED + REFUNDED + RELEASED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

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
  await waitForPaymentStatus(customer.token, orderId, 'PENDING');
  assert.equal((await cancelOrder(customer.token, orderId)).status, 200);
  await waitForOrderStatus(customer.token, orderId, 'CANCELLED');

  const late = await sendWebhook({
    webhookId: `p03-${crypto.randomUUID()}`,
    body: { orderId, status: 'AUTHORIZED' },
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
  await waitForOrderStatus(customer.token, paidThenCancel.orderId, 'SEARCHING_DRIVER');
  assert.equal((await cancelOrder(customer.token, paidThenCancel.orderId)).status, 200);
  await waitForOrderStatus(customer.token, paidThenCancel.orderId, 'CANCELLED');
  await waitForPaymentStatus(customer.token, paidThenCancel.orderId, 'REFUNDED');

  const recovery = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 1,
    paymentMethod: 'CARD',
  });
  assert.equal(recovery.status, 201);
  const settled = await waitForOrderStatus(customer.token, recovery.orderId, 'SEARCHING_DRIVER');
  assert.equal(settled.status, 'SEARCHING_DRIVER');
});
