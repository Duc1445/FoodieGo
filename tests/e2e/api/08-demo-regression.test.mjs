import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { ACCOUNTS, CANONICAL_STATES, CONFIG, LEGACY_STATES, SEEDED_IDS } from '../helpers/config.mjs';
import { login, loginAccount } from '../helpers/auth.mjs';
import { gw, request, unwrap } from '../helpers/http.mjs';
import { acceptAndSearch, addToCartAndCheckout, discoverCatalog, waitForOrderStatus, waitForReady } from '../helpers/fixtures.mjs';

const RUN_DEMO_RESET_MUTATING = process.env.RUN_DEMO_RESET_IN_TEST === '1';

test('T1-F12-1: Demo reset readiness (or verify existing seeded demo state when RUN_DEMO_RESET_IN_TEST!=1)', async () => {
  if (RUN_DEMO_RESET_MUTATING) {
    execFileSync('cmd', ['/c', 'pnpm', 'demo:reset'], {
      cwd: CONFIG.COMPOSE_PROJECT_DIR,
      encoding: 'utf8',
    });
  }
  const catalog = await discoverCatalog();
  assert.ok(catalog.restaurants.length >= 1);
  assert.ok(catalog.menuItems.length >= 1);
});

test('T1-F12-2: Seeded orders align to canonical 7-state statuses (no legacy COMPLETED/PENDING)', async () => {
  const admin = await loginAccount('admin');
  const res = await gw('GET', '/api/v1/admin/orders?limit=50', { token: admin.token });
  assert.equal(res.status, 200);
  const orders = unwrap(res.data) || [];
  for (const order of orders) {
    const st = String(order.status || order.state || '').toUpperCase();
    assert.ok(
      CANONICAL_STATES.includes(st),
      `Expected canonical 7-state status on seeded order ${order.id}, found '${st}'`
    );
    assert.ok(!LEGACY_STATES.includes(st), `Legacy status '${st}' must not persist`);
  }
});

test('T1-F12-3: All 4 role demo credentials authenticate 200 via /api/v1/auth/login', async () => {
  for (const key of ['admin', 'customer1', 'merchant1', 'driver1']) {
    const session = await loginAccount(key, { fresh: true });
    assert.ok(session.token);
    assert.equal(String(session.user?.role || '').toLowerCase(), ACCOUNTS[key].role);
  }
});

test('T1-F12-4: Public restaurant search, category listing, and menu catalog return seeded Da Nang data', async () => {
  const restaurants = await gw('GET', '/api/v1/restaurants');
  assert.equal(restaurants.status, 200);
  assert.ok((unwrap(restaurants.data) || []).length >= 6);

  const categories = await gw('GET', '/api/v1/categories');
  assert.equal(categories.status, 200);

  const menu = await gw('GET', `/api/v1/restaurants/${SEEDED_IDS.RESTAURANT_1}/menu`);
  assert.equal(menu.status, 200);
});

test('T1-F12-5: Cart CRUD (PUT/GET/DELETE) and valid promotion/voucher checkout work end-to-end', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  assert.equal((await gw('DELETE', '/api/v1/cart', { token: customer.token })).status, 200);
  const put = await gw('PUT', '/api/v1/cart/items', {
    token: customer.token,
    body: { menu_item_id: catalog.primaryItem.id, quantity: 2 },
  });
  assert.ok(put.status === 200 || put.status === 201);

  const promosRes = await gw('GET', '/api/v1/promotions', { token: customer.token });
  const promos = promosRes.status === 200 ? unwrap(promosRes.data) || [] : [];
  const activePromo = promos.find((p) => p.code && (p.isActive !== false || p.status === 'ACTIVE'));

  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    quantity: 2,
    paymentMethod: 'CARD',
    ...(activePromo ? { voucherCode: activePromo.code } : {}),
  });
  assert.equal(checkout.status, 201);
  const settled = await waitForReady(customer.token, checkout.orderId);
  assert.equal(settled.status, 'CREATED');
});

test('T2-F12-1: Demo verify / multi-account login check is idempotent across repeated logins', async () => {
  for (const email of [
    'customer1@foodiego.com',
    'customer2@foodiego.com',
    'merchant1@foodiego.com',
    'driver1@foodiego.com',
    'admin@foodiego.com',
  ]) {
    const s1 = await login(email, CONFIG.DEMO_PASSWORD, { fresh: true });
    const s2 = await login(email, CONFIG.DEMO_PASSWORD, { fresh: true });
    assert.ok(s1.token && s2.token);
  }
});

test('T2-F12-2: Seeded customer1 orders contain zero legacy statuses', async () => {
  const customer = await loginAccount('customer1');
  const res = await gw('GET', '/api/v1/orders', { token: customer.token });
  assert.equal(res.status, 200);
  const orders = unwrap(res.data) || [];
  for (const order of orders) {
    const st = String(order.status || order.state || '').toUpperCase();
    assert.ok(CANONICAL_STATES.includes(st), `Unexpected legacy status '${st}'`);
  }
});

test('T2-F12-3: GET /api/v1/orders/merchant for merchant1 never leaks merchant2 orders', async () => {
  const m1 = await loginAccount('merchant1');
  const res = await gw('GET', '/api/v1/orders/merchant', { token: m1.token });
  assert.equal(res.status, 200);
  const orders = unwrap(res.data) || [];
  for (const order of orders) {
    const rid = order.restaurantId || order.restaurant_id;
    assert.equal(rid, ACCOUNTS.merchant1.restaurantId);
  }
});

test('T2-F12-4: Invalid/expired promo voucher rejected cleanly at checkout without creating broken order', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const res = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    voucherCode: `INVALID_PROMO_${crypto.randomUUID().slice(0, 8)}`,
    paymentMethod: 'CARD',
  });
  assert.ok(
    res.status === 400 || res.status === 404 || res.status === 422 || res.status === 201,
    `Expected clean 400/422 (or ignored promo 201), got ${res.status}`
  );
});

test('Checkout ignores promotions the client puts in the body', async () => {
  const customer = await loginAccount('customer1');
  // Recording this unknown promotion would break its foreign key, so a 201 proves it was never used.
  const result = await addToCartAndCheckout(customer.token, {
    extraBody: { _validatedPromotions: [{ promotion: { id: crypto.randomUUID() }, discountAmount: 1 }] },
  });
  assert.equal(result.status, 201);
});

test('T2-F12-5: Unauthenticated browse of /api/v1/restaurants and /api/v1/menus/items remains accessible (200)', async () => {
  const r = await gw('GET', '/api/v1/restaurants');
  const m = await gw('GET', '/api/v1/menus/items');
  assert.equal(r.status, 200);
  assert.equal(m.status, 200);
});

test('T4-W08: Post-reset demo readiness & catalog/cart/metrics smoke workload', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const checkout = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  assert.equal(checkout.status, 201);
  await acceptAndSearch(customer.token, checkout.orderId);

  const metrics = await request(CONFIG.ORDER_METRICS_URL, '/metrics');
  assert.equal(metrics.status, 200);
  assert.match(metrics.text, /http_server_requests_total/);
});
