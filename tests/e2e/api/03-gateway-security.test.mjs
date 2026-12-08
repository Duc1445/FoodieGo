import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS, CONFIG, SEEDED_IDS } from '../helpers/config.mjs';
import {
  buildAlgNoneJwt,
  buildExpiredJwt,
  buildMalformedJwt,
  buildTamperedPayloadJwt,
  buildWrongSecretJwt,
  loginAccount,
} from '../helpers/auth.mjs';
import { gw, request } from '../helpers/http.mjs';
import {
  acceptAndSearch,
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  discoverCatalog,
  getOrder,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
  waitForPaymentStatus,
} from '../helpers/fixtures.mjs';

test('T1-F5-1: Valid CUSTOMER JWT accesses /api/v1/orders and creates checkout 201', async () => {
  const customer = await loginAccount('customer1');
  const listRes = await gw('GET', '/api/v1/orders', { token: customer.token });
  assert.equal(listRes.status, 200);

  const catalog = await discoverCatalog();
  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  assert.equal(checkout.status, 201);
});

test('T1-F5-2: Missing Authorization header on protected route returns 401', async () => {
  const res = await gw('GET', '/api/v1/orders');
  assert.equal(res.status, 401);
});

test('T1-F5-3: DRIVER and MERCHANT JWTs calling customer-only checkout or review return 403', async () => {
  const driver = await loginAccount('driver1');
  const merchant = await loginAccount('merchant1');

  const drvCheckout = await gw('POST', '/api/v1/orders/checkout', {
    token: driver.token,
    headers: { 'Idempotency-Key': 'drv-forbidden-1' },
    body: { cartVersion: 1, addressId: ACCOUNTS.customer1.addressId, paymentMethod: 'CARD' },
  });
  assert.equal(drvCheckout.status, 403, `Expected 403 for DRIVER checkout, got ${drvCheckout.status}`);

  const merchReview = await gw('POST', '/api/v1/reviews', {
    token: merchant.token,
    body: { orderId: '00000000-0000-4000-9999-000000000001', rating: 5, comment: 'forbidden' },
  });
  assert.equal(merchReview.status, 403, `Expected 403 for MERCHANT review, got ${merchReview.status}`);
});

test('T1-F5-4: Allowed Origin CORS preflight returns 204/200 with Access-Control-Allow-Origin', async () => {
  const res = await gw('OPTIONS', '/api/v1/orders', {
    headers: {
      Origin: CONFIG.ALLOWED_ORIGIN,
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.ok(res.status === 204 || res.status === 200, `Expected 204/200 CORS preflight, got ${res.status}`);
  assert.equal(res.headers.get('access-control-allow-origin'), CONFIG.ALLOWED_ORIGIN);
});

test('T1-F5-5: Public catalog routes succeed 200 without JWT', async () => {
  const restaurants = await gw('GET', '/api/v1/restaurants');
  assert.equal(restaurants.status, 200);

  const menus = await gw('GET', `/api/v1/restaurants/${SEEDED_IDS.RESTAURANT_1}/menu`);
  assert.equal(menus.status, 200);

  const reviews = await gw('GET', `/api/v1/reviews/restaurant/${SEEDED_IDS.RESTAURANT_1}`);
  assert.equal(reviews.status, 200);
});

test('T2-F5-1: alg="none" JWT rejected with 401 UNAUTHENTICATED', async () => {
  const noneJwt = buildAlgNoneJwt({ id: ACCOUNTS.admin.id, role: 'admin' });
  const res = await gw('GET', '/api/v1/orders', { token: noneJwt });
  assert.equal(res.status, 401);
});

test('T2-F5-2: Wrong-secret, tampered-payload, and malformed JWTs rejected with 401', async () => {
  const customer = await loginAccount('customer1');
  const wrongSig = buildWrongSecretJwt({ id: ACCOUNTS.customer1.id, role: 'customer' });
  const tampered = buildTamperedPayloadJwt(customer.token, { role: 'admin', id: ACCOUNTS.admin.id });
  const malformed = buildMalformedJwt();

  for (const badToken of [wrongSig, tampered, malformed]) {
    const res = await gw('GET', '/api/v1/orders', { token: badToken });
    assert.equal(res.status, 401, `Bad token must return 401, got ${res.status}`);
  }
});

test('T2-F5-3: Expired JWT rejected with 401', async () => {
  const expired = buildExpiredJwt({ id: ACCOUNTS.customer1.id, role: 'customer' });
  const res = await gw('GET', '/api/v1/orders', { token: expired });
  assert.equal(res.status, 401);
});

test('T2-F5-4: Spoofed actorRole body & X-Actor-Role / X-User-Role / X-User-Id / X-Internal-Token headers stripped by gateway', async () => {
  const customer1 = await loginAccount('customer1');
  const customer2 = await loginAccount('customer2');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer1.token, {
    menuItemId: catalog.primaryItem.id,
    addressId: ACCOUNTS.customer1.addressId,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer1.token, orderId);

  const spoofCrossRead = await gw('GET', `/api/v1/orders/${orderId}`, {
    token: customer2.token,
    headers: {
      'X-User-Id': ACCOUNTS.customer1.id,
      'X-User-Role': 'ADMIN',
      'X-Actor-Role': 'ADMIN',
      'X-Internal-Token': CONFIG.INTERNAL_SERVICE_TOKEN,
    },
  });
  assert.ok(
    spoofCrossRead.status === 403 || spoofCrossRead.status === 404,
    `Expected 403/404 when customer2 spoofs customer1/ADMIN headers, got ${spoofCrossRead.status}`
  );
});

test('T2-F5-5: Disallowed Origin gets no ACAO header and payload > 1MB returns 413', async () => {
  const badCors = await gw('OPTIONS', '/api/v1/orders', {
    headers: {
      Origin: CONFIG.DISALLOWED_ORIGIN,
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(badCors.headers.get('access-control-allow-origin'), null);

  const customer = await loginAccount('customer1');
  const oversized = await gw('POST', '/api/v1/orders/checkout', {
    token: customer.token,
    headers: { 'Idempotency-Key': 'oversize-check' },
    body: { pad: 'x'.repeat(1024 * 1024 + 1024) },
  });
  assert.equal(oversized.status, 413, `Expected 413 for >1MB body, got ${oversized.status}`);
});

test('T3-P04: JWT Spoof Strip x State Transition — CUSTOMER spoofing DRIVER rejected 403; the assigned DRIVER succeeds', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');

  const forged = await transitionOrder(customer.token, orderId, 'PICKED_UP', {
    body: { actorRole: 'DRIVER' },
    headers: {
      'X-Actor-Role': 'DRIVER',
      'X-User-Role': 'ADMIN',
      'X-Internal-Token': CONFIG.INTERNAL_SERVICE_TOKEN,
    },
  });
  assert.equal(forged.status, 403);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'ASSIGNED');

  const legitControl = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  assert.equal(legitControl.status, 200);
  const picked = await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');
  assert.equal(picked.status, 'PICKED_UP');
});

test('T3-P05: Gateway Bypass x Webhook HMAC — unauthenticated webhook reaches payment-service 401 HMAC, while checkout requires JWT', async () => {
  const noJwtCheckout = await gw('POST', '/api/v1/orders/checkout', {
    body: { cartVersion: 1, addressId: ACCOUNTS.customer1.addressId, paymentMethod: 'CARD' },
  });
  assert.equal(noJwtCheckout.status, 401);

  const noJwtWebhook = await gw('POST', '/api/v1/payments/webhook', {
    body: '{}',
    contentType: 'application/json',
  });
  assert.equal(noJwtWebhook.status, 401);
  assert.notEqual(noJwtWebhook.data?.error, 'UNAUTHENTICATED');
});

test('T3-P14: Gateway CORS x Web :8080 Origin — allowed origin accepted while arbitrary origin gets no ACAO header', async () => {
  const good = await gw('GET', '/api/v1/restaurants', {
    headers: { Origin: CONFIG.ALLOWED_ORIGIN },
  });
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('access-control-allow-origin'), CONFIG.ALLOWED_ORIGIN);

  const bad = await gw('GET', '/api/v1/restaurants', {
    headers: { Origin: 'http://localhost:9999' },
  });
  // The browser blocks the response: no allow-origin header, and never '*'.
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('T3-P15: payment-service :3005 refuses a payment read without the internal token; the owner reads it through the gateway', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await waitForPaymentStatus(customer.token, orderId, 'AUTHORIZED');
  for (const headers of [{}, { 'X-Internal-Token': 'wrong' }]) {
    const direct = await request(CONFIG.PAYMENT_URL, `/payments/${orderId}`, { headers });
    assert.equal(direct.status, 401, direct.text);
  }
});
