import test from 'node:test';
import assert from 'node:assert/strict';
import { loginAccount } from '../helpers/auth.mjs';
import { queryDb } from '../helpers/docker.mjs';
import {
  acceptAndSearch,
  addToCartAndCheckout,
  discoverCatalog,
  waitForPaymentStatus,
} from '../helpers/fixtures.mjs';
import {
  DANANG,
  adminToken,
  driverStatus,
  driverTakesOrder,
  getOrderRaw,
  setBots,
  waitStatus,
} from '../helpers/live.mjs';

test('T11-09: cash food order is offered to a real driver standing at the restaurant and runs to DELIVERED with a cash payment', { timeout: 120_000 }, async () => {
  await setBots(await adminToken(), DANANG.city, 0);
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  const { status, orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CASH',
  });
  assert.equal(status, 201);
  await acceptAndSearch(customer.token, orderId, { cod: true });

  const order = await getOrderRaw(customer.token, orderId);
  assert.equal(order.serviceType, 'FOOD');
  assert.ok(Number.isFinite(order.pickup?.lat) && Number.isFinite(order.pickup?.lng), 'order exposes the pickup point');

  // No card flow for cash: nothing authorized, nothing requested.
  const preRows = queryDb(`SELECT status FROM payments WHERE order_id = '${orderId}'`);
  assert.ok(!/AUTHORIZED|PENDING/.test(preRows), `cash order must not enter the card flow, got: ${preRows}`);

  const { token: driverToken, offer, acceptRes } = await driverTakesOrder('driver1', orderId, order.pickup, {
    timeoutMs: 20_000,
  });
  assert.equal(offer.orderId, orderId);
  assert.ok(offer.cashToCollectVnd > 0, 'driver is told how much cash to collect');
  assert.equal(acceptRes.status, 200, acceptRes.text);
  await waitStatus(orderId, 'ASSIGNED', customer.token);

  assert.equal((await driverStatus(driverToken, orderId, 'PICKED_UP')).status, 200);
  await waitStatus(orderId, 'PICKED_UP', customer.token);
  assert.equal((await driverStatus(driverToken, orderId, 'DELIVERED')).status, 200);
  await waitStatus(orderId, 'DELIVERED', customer.token);

  await waitForPaymentStatus(customer.token, orderId, 'CAPTURED', { timeoutMs: 20_000 });
  const rows = queryDb(`SELECT payment_method || '|' || status FROM payments WHERE order_id = '${orderId}'`).split('\n');
  assert.equal(rows.length, 1, `exactly one payment row, got ${rows}`);
  assert.match(rows[0], /^cash\|CAPTURED$/i);
});
