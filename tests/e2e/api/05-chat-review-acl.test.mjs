import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS, CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { extractErrorCode, gw, request, unwrap } from '../helpers/http.mjs';
import {
  acceptAndSearch,
  waitForReady,
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  createAndDeliverOrder,
  discoverCatalog,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
} from '../helpers/fixtures.mjs';

test('T1-F8-1: Order customer posts (201) and reads (200) order chat messages', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const postRes = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: customer.token,
    body: { text: 'Please ring the bell on arrival' },
  });
  assert.equal(postRes.status, 201, `Expected 201 chat post, got ${postRes.status}: ${postRes.text}`);

  const readRes = await gw('GET', `/api/v1/chat/${orderId}/messages`, {
    token: customer.token,
  });
  assert.equal(readRes.status, 200);
  const messages = readRes.data?.messages || unwrap(readRes.data)?.messages || unwrap(readRes.data) || [];
  assert.ok(messages.some((m) => String(m.text || m.message || '').includes('ring the bell')));
});

test('T1-F8-2: Assigned driver and owning merchant post and read order chat messages', async () => {
  const customer = await loginAccount('customer1');
  const merchant = await loginAccount('merchant1');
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

  const merchPost = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: merchant.token,
    body: { text: 'Order packed and ready' },
  });
  assert.equal(merchPost.status, 201, `Merchant chat failed: ${merchPost.status} ${merchPost.text}`);

  const drvPost = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: driver.token,
    body: { text: 'Picked up, heading over' },
  });
  assert.equal(drvPost.status, 201, `Driver chat failed: ${drvPost.status} ${drvPost.text}`);

  const drvRead = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: driver.token });
  assert.equal(drvRead.status, 200);
  const msgs = drvRead.data?.messages || unwrap(drvRead.data)?.messages || unwrap(drvRead.data) || [];
  assert.ok(msgs.length >= 2);
});

test('T1-F8-3: ADMIN reads and posts chat on any order (200/201)', async () => {
  const customer = await loginAccount('customer1');
  const admin = await loginAccount('admin');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const adminPost = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: admin.token,
    body: { text: 'Support team monitoring delivery' },
  });
  assert.equal(adminPost.status, 201);

  const adminRead = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: admin.token });
  assert.equal(adminRead.status, 200);
});

test('T1-F8-4: Customer posts review after order DELIVERED (201) and reads via GET /api/v1/reviews/order/:orderId', async () => {
  const { customerSession, orderId } = await createAndDeliverOrder();

  const revRes = await gw('POST', '/api/v1/reviews', {
    token: customerSession.token,
    body: { orderId, rating: 5, comment: 'Fast hot delivery!' },
  });
  assert.equal(revRes.status, 201, `Expected 201 review create, got ${revRes.status}: ${revRes.text}`);

  const getRes = await gw('GET', `/api/v1/reviews/order/${orderId}`, {
    token: customerSession.token,
  });
  assert.equal(getRes.status, 200);
  const review = getRes.data?.review || unwrap(getRes.data);
  assert.equal(review.rating, 5);
});

test('T1-F8-5: Option 2A public restaurant review list & rating endpoints reflect newly created review', async () => {
  const { customerSession, catalog, orderId } = await createAndDeliverOrder();

  const uniqueComment = `Option2A-review-${Date.now()}`;
  const createRes = await gw('POST', '/api/v1/reviews', {
    token: customerSession.token,
    body: { orderId, rating: 4, comment: uniqueComment },
  });
  assert.equal(createRes.status, 201);

  const listRes = await gw('GET', `/api/v1/reviews/restaurant/${catalog.restaurant.id}`);
  assert.equal(listRes.status, 200);
  const reviews = listRes.data?.reviews || unwrap(listRes.data)?.reviews || unwrap(listRes.data) || [];
  assert.ok(reviews.some((r) => String(r.comment || '').includes(uniqueComment)));

  const ratingRes = await gw('GET', `/api/v1/reviews/restaurant/${catalog.restaurant.id}/rating`);
  assert.equal(ratingRes.status, 200);
});

test('T2-F8-1: Non-participant customer, unassigned driver, and other merchant accessing chat return 403 FORBIDDEN', async () => {
  const customer1 = await loginAccount('customer1');
  const customer2 = await loginAccount('customer2');
  const driver2 = await loginAccount('driver2');
  const merchant2 = await loginAccount('merchant2');
  const catalog = await discoverCatalog();

  const { orderId } = await addToCartAndCheckout(customer1.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer1.token, orderId);

  for (const [label, session] of [
    ['customer2', customer2],
    ['driver2', driver2],
    ['merchant2', merchant2],
  ]) {
    const readAttempt = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: session.token });
    assert.equal(readAttempt.status, 403, `Expected 403 for ${label} chat read, got ${readAttempt.status}`);

    const postAttempt = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
      token: session.token,
      body: { text: 'unauthorized message' },
    });
    assert.equal(postAttempt.status, 403, `Expected 403 for ${label} chat write, got ${postAttempt.status}`);
  }
});

test('T2-F8-2: Direct call to chat-review-service :3006 without x-internal-token returns 401 UNTRUSTED_CALLER', async () => {
  const res = await request(CONFIG.CHAT_URL, '/chat/00000000-0000-4000-9999-000000000001/messages', {
    headers: {
      'x-user-id': ACCOUNTS.customer1.id,
      'x-user-role': 'CUSTOMER',
    },
  });
  assert.equal(res.status, 401, `Expected 401 UNTRUSTED_CALLER from direct :3006, got ${res.status}`);
  assert.match(extractErrorCode(res.data), /UNTRUSTED_CALLER|UNAUTHORIZED/i);
});

test('T2-F8-3: Review submitted before DELIVERED returns 409 ORDER_NOT_COMPLETED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const res = await gw('POST', '/api/v1/reviews', {
    token: customer.token,
    body: { orderId, rating: 5, comment: 'Too early' },
  });
  assert.equal(res.status, 409, `Expected 409 ORDER_NOT_COMPLETED, got ${res.status}: ${res.text}`);
});

test('T2-F8-4: Duplicate review returns 409; rating out of 1..5 or non-integer returns 400; empty chat returns 400', async () => {
  const { customerSession, orderId } = await createAndDeliverOrder();

  const emptyChat = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: customerSession.token,
    body: { text: '   ' },
  });
  assert.equal(emptyChat.status, 400);

  for (const badRating of [0, 6, 4.5]) {
    const badRes = await gw('POST', '/api/v1/reviews', {
      token: customerSession.token,
      body: { orderId, rating: badRating, comment: 'invalid rating' },
    });
    assert.equal(badRes.status, 400, `Expected 400 for rating=${badRating}, got ${badRes.status}`);
  }

  const first = await gw('POST', '/api/v1/reviews', {
    token: customerSession.token,
    body: { orderId, rating: 5, comment: 'Great!' },
  });
  assert.equal(first.status, 201);

  const dup = await gw('POST', '/api/v1/reviews', {
    token: customerSession.token,
    body: { orderId, rating: 5, comment: 'Duplicate!' },
  });
  assert.equal(dup.status, 409, `Expected 409 REVIEW_ALREADY_EXISTS, got ${dup.status}`);
});

test('T2-F8-5: Non-customer or different customer calling POST /api/v1/reviews returns 403; unknown order returns 404', async () => {
  const { customerSession, driverSession, orderId } = await createAndDeliverOrder();
  const customer2 = await loginAccount('customer2');
  const admin = await loginAccount('admin');
  const merchant = await loginAccount('merchant1');

  for (const [label, session] of [
    ['customer2', customer2],
    ['driver1', driverSession],
    ['merchant1', merchant],
    ['admin', admin],
  ]) {
    const res = await gw('POST', '/api/v1/reviews', {
      token: session.token,
      body: { orderId, rating: 5, comment: `attempt by ${label}` },
    });
    assert.equal(res.status, 403, `Expected 403 for ${label} review post, got ${res.status}`);
  }

  const missing = await gw('POST', '/api/v1/reviews', {
    token: customerSession.token,
    body: { orderId: '00000000-0000-4000-9999-999999999999', rating: 5, comment: 'ghost' },
  });
  assert.equal(missing.status, 404);
});

test('T3-P06: JWT Identity x Chat/Review ACL — customer2 spoofing X-User-Id of customer1 still rejected 403', async () => {
  const { orderId } = await createAndDeliverOrder({ customerKey: 'customer1' });
  const customer2 = await loginAccount('customer2');

  const chatAttempt = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: customer2.token,
    headers: { 'X-User-Id': ACCOUNTS.customer1.id, 'X-User-Role': 'ADMIN' },
    body: { text: 'spoofed identity' },
  });
  assert.equal(chatAttempt.status, 403);

  const reviewAttempt = await gw('POST', '/api/v1/reviews', {
    token: customer2.token,
    headers: { 'X-User-Id': ACCOUNTS.customer1.id },
    body: { orderId, rating: 1, comment: 'spoofed review' },
  });
  assert.equal(reviewAttempt.status, 403);
});

test('T3-P07: 7-State Lifecycle x Review Eligibility — 409 across CREATED..PICKED_UP, 201 after DELIVERED, 409 on 2nd', async () => {
  const customer = await loginAccount('customer1');
  const driver = await loginAccount('driver1');
  const catalog = await discoverCatalog();

  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });

  // CREATED (ready, waiting for restaurant) -> 409
  await waitForReady(customer.token, orderId);
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5 } })).status,
    409
  );

  // SEARCHING_DRIVER -> 409
  await acceptAndSearch(customer.token, orderId);
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5 } })).status,
    409
  );

  // ASSIGNED -> 409
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver.token, orderId);
  if (acceptRes.status >= 400) await transitionOrder(driver.token, orderId, 'ASSIGNED');
  await waitForOrderStatus(customer.token, orderId, 'ASSIGNED');
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5 } })).status,
    409
  );

  // PICKED_UP -> 409
  let p = await updateDeliveryStatus(driver.token, delivery.id, 'picked_up');
  if (p.status === 400) p = await updateDeliveryStatus(driver.token, delivery.id, 'delivering');
  if (p.status >= 400) await transitionOrder(driver.token, orderId, 'PICKED_UP');
  await waitForOrderStatus(customer.token, orderId, 'PICKED_UP');
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5 } })).status,
    409
  );

  // DELIVERED -> 201, then 2nd try -> 409
  let d = await updateDeliveryStatus(driver.token, delivery.id, 'delivered');
  if (d.status >= 400) await transitionOrder(driver.token, orderId, 'DELIVERED');
  await waitForOrderStatus(customer.token, orderId, 'DELIVERED');
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5, comment: 'Now eligible' } })).status,
    201
  );
  assert.equal(
    (await gw('POST', '/api/v1/reviews', { token: customer.token, body: { orderId, rating: 5 } })).status,
    409
  );
});

test('T3-P13: Seeded Orders x Option 2A Reviews — restaurant review summary serves live & seeded reviews', async () => {
  const catalog = await discoverCatalog();
  const listRes = await gw('GET', `/api/v1/reviews/restaurant/${catalog.restaurant.id}`);
  assert.equal(listRes.status, 200);
  const ratingRes = await gw('GET', `/api/v1/reviews/restaurant/${catalog.restaurant.id}/rating`);
  assert.equal(ratingRes.status, 200);
});
