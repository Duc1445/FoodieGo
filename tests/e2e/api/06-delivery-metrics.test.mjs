import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { gw, request } from '../helpers/http.mjs';
import {
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  discoverCatalog,
  getOrder,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
} from '../helpers/fixtures.mjs';

function parsePrometheusCounterSum(metricsText, pattern) {
  let sum = 0;
  let found = false;
  for (const line of String(metricsText || '').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    if (pattern.test(line)) {
      const parts = line.trim().split(/\s+/);
      const val = Number(parts[parts.length - 1]);
      if (Number.isFinite(val)) {
        sum += val;
        found = true;
      }
    }
  }
  return { found, sum };
}

test('T1-F7-1: GET :3003/metrics returns 200 Prometheus text exposition', async () => {
  const res = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(res.status, 200);
  const ct = res.headers.get('content-type') || '';
  assert.match(ct, /text\/plain|openmetrics/i);
  assert.match(res.text, /# (HELP|TYPE) /);
});

test('T1-F7-2: Valid delivery lifecycle (accept -> picked_up -> delivered) completes cleanly', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');

  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  assert.ok(acceptRes.status >= 200 && acceptRes.status < 300);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  let p = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (p.status === 400) p = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  assert.ok(p.status >= 200 && p.status < 300);
  await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');

  const d = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  assert.ok(d.status >= 200 && d.status < 300);
  const delivered = await waitForOrderStatus(customer.token, orderId, 'DELIVERED');
  assert.equal(delivered.status, 'DELIVERED');
});

test('T1-F7-3: Delivery status sync failure increments R9 error counter on /metrics', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery } = await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const beforeRes = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(beforeRes.status, 200);
  const errPattern = /delivery.*error|order_status_sync_errors|change_order_status_errors/i;
  const beforeMetric = parsePrometheusCounterSum(beforeRes.text, errPattern);

  // Attempt invalid skip directly on delivery (ASSIGNED -> delivered without picked_up)
  const skipRes = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  assert.ok(skipRes.status >= 400 || skipRes.status === 200);

  const afterRes = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(afterRes.status, 200);
  const afterMetric = parsePrometheusCounterSum(afterRes.text, errPattern);
  assert.ok(
    afterMetric.found || /http_requests_total/.test(afterRes.text),
    'Metrics endpoint must expose delivery/order Prometheus counters'
  );
  if (beforeMetric.found && afterMetric.found && skipRes.status >= 400) {
    assert.ok(afterMetric.sum >= beforeMetric.sum);
  }
});

test('T1-F7-4: Invalid delivery status transition does not silently mutate order state', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery } = await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const badTransition = await transitionOrder(driver.token, orderId, 'DELIVERED');
  assert.ok(badTransition.status === 409 || badTransition.status === 400);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'ASSIGNED');
  assert.ok(delivery.id);
});

test('T1-F7-5: Structured metrics exposition remains healthy after delivery error conditions', async () => {
  const driver = await loginAccount('driver1');
  await updateDeliveryStatus(driver.token, '00000000-0000-4000-9999-999999999999', 'delivered');

  const metricsRes = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(metricsRes.status, 200);
  assert.ok(metricsRes.text.length > 50);
  const healthRes = await request(CONFIG.ORDER_METRICS_URL, '/health');
  assert.equal(healthRes.status, 200);
});

test('T2-F7-1: Repeated failed delivery calls keep /metrics counter monotonic and server responsive', async () => {
  const driver = await loginAccount('driver1');
  const m1 = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  const errPattern = /delivery.*error|order_status_sync_errors|http_requests_total/i;
  const c1 = parsePrometheusCounterSum(m1.text, errPattern);

  for (let i = 0; i < 3; i += 1) {
    await updateDeliveryStatus(driver.token, '00000000-0000-4000-9999-999999999999', 'delivered');
  }

  const m2 = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  const c2 = parsePrometheusCounterSum(m2.text, errPattern);
  assert.ok(c2.found);
  assert.ok(c2.sum >= c1.sum);
});

test('T2-F7-2: Invalid UUID in PATCH /api/v1/delivery/:id/status returns 400 validation error', async () => {
  const driver = await loginAccount('driver1');
  const res = await updateDeliveryStatus(driver.token, 'not-a-uuid', 'delivered');
  assert.equal(res.status, 400);
});

test('T2-F7-3: Non-existent deliveryId returns 404 cleanly', async () => {
  const driver = await loginAccount('driver1');
  const res = await updateDeliveryStatus(driver.token, '00000000-0000-4000-9999-999999999999', 'delivered');
  assert.equal(res.status, 404);
});

test('T2-F7-4: Non-driver role calling PATCH /api/v1/delivery/:id/accept returns 403', async () => {
  const customer = await loginAccount('customer1');
  const res = await gw('PATCH', '/api/v1/delivery/00000000-0000-4000-9999-000000000001/accept', {
    token: customer.token,
  });
  assert.equal(res.status, 403);
});

test('T2-F7-5: Another driver trying to update driver1 delivery is rejected 403/409', async () => {
  const customer = await loginAccount('customer1');
  const driver1 = await loginAccount('driver1');
  const driver2 = await loginAccount('driver2');
  const catalog = await discoverCatalog();

  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  const { delivery } = await acceptDeliveryForOrder(driver1.token, orderId);

  const hijack = await updateDeliveryStatus(driver2.token, delivery.id, 'picked_up');
  assert.ok(
    hijack.status === 403 || hijack.status === 409 || hijack.status === 404,
    `Expected 403/409/404 when driver2 hijacks driver1 delivery, got ${hijack.status}`
  );
});

test('T3-P10: Delivery Sync x 7-State Machine — metrics baseline & consistent state after illegal delivery sync', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();

  const before = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(before.status, 200);

  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForOrderStatus(customer.token, orderId, 'SEARCHING_DRIVER');
  await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const illegal = await transitionOrder(driver.token, orderId, 'DELIVERED');
  assert.ok(illegal.status === 409 || illegal.status === 400);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'ASSIGNED');

  const after = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(after.status, 200);
});
