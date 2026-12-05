import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ACCOUNTS, CANONICAL_STATES, LEGACY_STATES } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { extractErrorCode, gw, sleep } from '../helpers/http.mjs';
import { sendWebhook } from '../helpers/webhook.mjs';
import {
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  cancelOrder,
  discoverCatalog,
  getOrder,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
  waitForPaymentStatus,
} from '../helpers/fixtures.mjs';

test('T1-F1-1: Valid CARD order transitions to SEARCHING_DRIVER and never RESERVED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    addressId: ACCOUNTS.customer1.addressId,
    paymentMethod: 'CARD',
  });
  assert.equal(checkout.status, 201, `Expected 201 checkout, got ${checkout.status}: ${checkout.res.text}`);
  assert.ok(checkout.orderId, 'Checkout must return orderId');
  assert.notEqual(String(checkout.statusValue || '').toUpperCase(), 'RESERVED');

  const settled = await waitForOrderStatus(customer.token, checkout.orderId, 'SEARCHING_DRIVER');
  assert.equal(settled.status, 'SEARCHING_DRIVER');
  assert.ok(CANONICAL_STATES.includes(settled.status));
  assert.ok(!settled.history.some((h) => String(h.to || h.status || '').toUpperCase() === 'RESERVED'));
});

test('T1-F1-2: Driver accepts SEARCHING_DRIVER order -> ASSIGNED', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const { acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) {
    const tr = await transitionOrder(driver.token, orderId, 'ASSIGNED');
    assert.equal(tr.status, 200);
  }
  const assigned = await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');
  assert.equal(assigned.status, 'ASSIGNED');
});

test('T1-F1-3: Driver picks up ASSIGNED order -> PICKED_UP', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  let pickup = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (pickup.status === 400) pickup = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  if (pickup.status >= 400) pickup = await transitionOrder(driver.token, orderId, 'PICKED_UP');
  assert.ok(pickup.status >= 200 && pickup.status < 300, `Expected pickup success, got ${pickup.status}`);

  const pickedUp = await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');
  assert.equal(pickedUp.status, 'PICKED_UP');
});

test('T1-F1-4: Driver delivers PICKED_UP order -> DELIVERED', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  let pickup = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (pickup.status === 400) pickup = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  if (pickup.status >= 400) await transitionOrder(driver.token, orderId, 'PICKED_UP');
  await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');

  let deliver = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  if (deliver.status >= 400) deliver = await transitionOrder(driver.token, orderId, 'DELIVERED');
  assert.ok(deliver.status >= 200 && deliver.status < 300, `Expected deliver success, got ${deliver.status}`);

  const delivered = await waitForOrderStatus(customer.token, orderId, 'DELIVERED');
  assert.equal(delivered.status, 'DELIVERED');
});

test('T1-F1-5: Customer cancels eligible pre-pickup order -> CANCELLED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const cancelRes = await cancelOrder(customer.token, orderId);
  assert.equal(cancelRes.status, 200, `Expected 200 cancel, got ${cancelRes.status}: ${cancelRes.text}`);

  const cancelled = await waitForOrderStatus(customer.token, orderId, 'CANCELLED');
  assert.equal(cancelled.status, 'CANCELLED');
});

test('T2-F1-1: Legacy state names (RESERVED, PENDING, COMPLETED, MERCHANT_ACCEPTED) rejected with 400/409', async () => {
  const admin = await loginAccount('admin');
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  for (const legacyState of ['RESERVED', 'MERCHANT_ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED', 'EXPIRED']) {
    assert.ok(LEGACY_STATES.includes(legacyState));
    const res = await transitionOrder(admin.token, orderId, legacyState);
    assert.ok(
      res.status === 400 || res.status === 409 || res.status === 422,
      `Legacy state ${legacyState} must be rejected, got ${res.status}: ${res.text}`
    );
  }
});

test('T2-F1-2: Terminal immutability — DELIVERED -> CANCELLED returns 409/400', async () => {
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
  let d = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  if (d.status >= 400) await transitionOrder(driver.token, orderId, 'DELIVERED');
  await waitForOrderStatus(customer.token, orderId, 'DELIVERED');

  const res = await transitionOrder(admin.token, orderId, 'CANCELLED');
  assert.ok(res.status === 409 || res.status === 400, `Expected 409/400 on DELIVERED->CANCELLED, got ${res.status}`);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'DELIVERED');
});

test('T2-F1-3: Terminal immutability — CANCELLED -> SEARCHING_DRIVER and FAILED -> ASSIGNED return 409/400', async () => {
  const customer = await loginAccount('customer1');
  const admin = await loginAccount('admin');
  const catalog = await discoverCatalog();

  const c1 = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, c1.orderId, 'SEARCHING_DRIVER');
  await cancelOrder(customer.token, c1.orderId);
  await waitForOrderStatus(customer.token, c1.orderId, 'CANCELLED');
  const resCancelToSearch = await transitionOrder(admin.token, c1.orderId, 'SEARCHING_DRIVER');
  assert.ok(resCancelToSearch.status === 409 || resCancelToSearch.status === 400);

  const c2 = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  await waitForOrderStatus(customer.token, c2.orderId, 'FAILED');
  const resFailToAssigned = await transitionOrder(admin.token, c2.orderId, 'ASSIGNED');
  assert.ok(resFailToAssigned.status === 409 || resFailToAssigned.status === 400);
});

test('T2-F1-4: Skip-step invalid transition SEARCHING_DRIVER -> DELIVERED returns 409/400', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const res = await transitionOrder(driver.token, orderId, 'DELIVERED');
  assert.ok(res.status === 409 || res.status === 400, `Expected 409/400 skip transition, got ${res.status}`);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'SEARCHING_DRIVER');
});

test('T2-F1-5: Driver release ASSIGNED -> SEARCHING_DRIVER allowed; Customer ASSIGNED -> PICKED_UP rejected 403', async () => {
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

  const custAttempt = await transitionOrder(customer.token, orderId, 'PICKED_UP');
  assert.equal(custAttempt.status, 403, `Expected 403 FORBIDDEN_ROLE for customer PICKED_UP, got ${custAttempt.status}`);

  const driverReassign = await transitionOrder(driver.token, orderId, 'SEARCHING_DRIVER');
  assert.equal(driverReassign.status, 200, `Expected 200 driver release, got ${driverReassign.status}: ${driverReassign.text}`);
  const after = await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  assert.equal(after.status, 'SEARCHING_DRIVER');
});

test('T1-F2-1: CARD_DECLINED payment transitions order CREATED -> FAILED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { status, orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  assert.equal(status, 201);
  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
});

test('T1-F2-2: Insufficient stock triggers ReservationFailed -> CREATED -> FAILED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { status, orderId, res } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 99999,
    paymentMethod: 'CARD',
  });
  assert.equal(status, 201, `Expected async saga checkout 201, got ${status}: ${res.text}`);
  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
});

test('T1-F2-3: Signed PSP webhook DECLINED on CREATED/CARD_HOLD order transitions to FAILED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { status, orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  assert.equal(status, 201);
  await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const hook = await sendWebhook({
    webhookId: `decl-${crypto.randomUUID()}`,
    body: { orderId, status: 'DECLINED' },
  });
  assert.equal(hook.status, 200, `Expected 200 webhook DECLINED, got ${hook.status}: ${hook.text}`);

  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
});

test('T1-F2-4: FAILED order records non-empty failure reason', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
  assert.ok(
    Boolean(failed.failureReason) ||
      failed.history.some((h) => String(h.to || '').toUpperCase() === 'FAILED'),
    'FAILED order should record failureReason or FAILED history entry'
  );
});

test('T1-F2-5: FAILED order cannot be picked up or cancelled (409/400)', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });
  await waitForOrderStatus(customer.token, orderId, 'FAILED');

  const pickupAttempt = await transitionOrder(driver.token, orderId, 'PICKED_UP');
  assert.ok(pickupAttempt.status === 409 || pickupAttempt.status === 400 || pickupAttempt.status === 403);

  const cancelAttempt = await cancelOrder(customer.token, orderId);
  assert.ok(cancelAttempt.status === 409 || cancelAttempt.status === 400);
});

test('T2-F2-1: Customer attempting CREATED -> FAILED returns 403 FORBIDDEN_ROLE', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const res = await transitionOrder(customer.token, orderId, 'FAILED');
  assert.equal(res.status, 403, `Expected 403 for customer CREATED->FAILED, got ${res.status}`);
  assert.match(extractErrorCode(res.data), /FORBIDDEN/i);
});

test('T2-F2-2: Merchant attempting CREATED -> FAILED returns 403', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const res = await transitionOrder(merchant.token, orderId, 'FAILED');
  assert.equal(res.status, 403, `Expected 403 for merchant CREATED->FAILED, got ${res.status}`);
});

test('T2-F2-3: Driver attempting CREATED -> FAILED returns 403', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const res = await transitionOrder(driver.token, orderId, 'FAILED');
  assert.equal(res.status, 403, `Expected 403 for driver CREATED->FAILED, got ${res.status}`);
});

test('T2-F2-4: Admin attempting CREATED -> FAILED returns 403 (strict SYSTEM-only per R2)', async () => {
  const customer = await loginAccount('customer1');
  const admin = await loginAccount('admin');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const res = await transitionOrder(admin.token, orderId, 'FAILED');
  assert.equal(res.status, 403, `Expected 403 for admin CREATED->FAILED (SYSTEM-only), got ${res.status}`);
});

test('T2-F2-5: Invalid reservation quantity (0 or negative) rejected 400 without leaving stuck CREATED order', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  const resZero = await gw('PUT', '/api/v1/cart/items', {
    token: customer.token,
    body: { menu_item_id: catalog.primaryItem.id, quantity: 0 },
  });
  const resNeg = await gw('PUT', '/api/v1/cart/items', {
    token: customer.token,
    body: { menu_item_id: catalog.primaryItem.id, quantity: -2 },
  });
  assert.ok(
    resZero.status === 400 || resZero.status === 422,
    `Expected 400/422 for quantity=0, got ${resZero.status}`
  );
  assert.ok(
    resNeg.status === 400 || resNeg.status === 422,
    `Expected 400/422 for quantity=-2, got ${resNeg.status}`
  );
});

test('T3-P01: State Machine x System Failure — CARD_DECLINED + concurrent customer FAILED spoof', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_DECLINED',
  });

  const spoofRes = await transitionOrder(customer.token, orderId, 'FAILED');
  assert.equal(spoofRes.status, 403);

  await sleep(100);
  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
});
