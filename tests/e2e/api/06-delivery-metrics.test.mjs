import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { gw, request } from '../helpers/http.mjs';
import {
  acceptAndSearch,
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  discoverCatalog,
  getOrder,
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
  await acceptAndSearch(customer.token, orderId);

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

test('T1-F7-3: Skipping PICKED_UP via driver-status is rejected and /metrics stays healthy', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);
  const { delivery } = await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  // Attempt invalid skip directly on delivery (ASSIGNED -> delivered without picked_up)
  const skipRes = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  assert.ok(skipRes.status >= 400, `Expected skip to fail, got ${skipRes.status}`);

  // The skip never reaches the state machine; metrics stay up and the order stays ASSIGNED.
  const afterRes = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(afterRes.status, 200);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'ASSIGNED');
});

test('T1-F7-4: Invalid delivery status transition does not silently mutate order state', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);
  const { delivery } = await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const badTransition = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  assert.ok(badTransition.status === 409 || badTransition.status === 400);
  const { order } = await getOrder(customer.token, orderId);
  assert.equal(order.status, 'ASSIGNED');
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
  const errPattern = /^http_server_requests_total/;
  const c1 = parsePrometheusCounterSum(m1.text, errPattern);

  for (let i = 0; i < 3; i += 1) {
    await updateDeliveryStatus(driver.token, '00000000-0000-4000-9999-999999999999', 'delivered');
  }

  const m2 = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  const c2 = parsePrometheusCounterSum(m2.text, errPattern);
  assert.ok(c2.found);
  assert.ok(c2.sum >= c1.sum);
});

test('T2-F7-2: Invalid UUID in POST /api/v1/orders/:id/driver-status is rejected 400/404', async () => {
  const driver = await loginAccount('driver1');
  const res = await updateDeliveryStatus(driver.token, 'not-a-uuid', 'delivered');
  assert.ok([400, 404].includes(res.status), `got ${res.status}`);
});

test('T2-F7-3: Non-existent order id on driver-status is refused 403/404 cleanly', async () => {
  const driver = await loginAccount('driver1');
  const res = await updateDeliveryStatus(driver.token, '00000000-0000-4000-9999-999999999999', 'delivered');
  assert.ok([403, 404].includes(res.status), `got ${res.status}`);
});

test('T2-F7-4: Self-accept is removed: driver PATCH /delivery/:id/accept is 410 SELF_ACCEPT_REMOVED, customer is refused', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const url = '/api/v1/delivery/00000000-0000-4000-9999-000000000001/accept';
  const asDriver = await gw('PATCH', url, { token: driver.token });
  assert.equal(asDriver.status, 410);
  assert.equal(asDriver.data?.code, 'SELF_ACCEPT_REMOVED');
  const asCustomer = await gw('PATCH', url, { token: customer.token });
  assert.ok([403, 410].includes(asCustomer.status), `got ${asCustomer.status}`);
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
  await acceptAndSearch(customer.token, orderId);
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
  await acceptAndSearch(customer.token, orderId);
  const { delivery } = await acceptDeliveryForOrder(driver.token, orderId);
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const illegal = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  assert.ok(illegal.status === 409 || illegal.status === 400);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'ASSIGNED');

  const after = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(after.status, 200);
});
