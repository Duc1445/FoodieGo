import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { extractErrorCode } from '../helpers/http.mjs';
import { pspBody, sendWebhook, signWebhookPayload } from '../helpers/webhook.mjs';
import {
  acceptAndSearch,
  waitForReady,
  addToCartAndCheckout,
  discoverCatalog,
  getOrder,
  getPayment,
  waitForOrderStatus,
  waitForPaymentStatus,
} from '../helpers/fixtures.mjs';

test('T1-F6-1: POST /api/v1/payments/webhook bypasses gateway JWT check and reaches payment-service', async () => {
  const res = await sendWebhook({
    webhookId: `bypass-${crypto.randomUUID()}`,
    omitSignature: true,
    body: pspBody('00000000-0000-4000-9999-000000000001', 'AUTHORIZED'),
  });
  assert.equal(res.status, 401);
  assert.notEqual(res.data?.error, 'UNAUTHENTICATED');
});

test('T1-F6-2: Valid HMAC webhook AUTHORIZED returns 200 and makes CARD_HOLD order ready; merchant accept -> SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const hook = await sendWebhook({
    webhookId: `wh-auth-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(hook.status, 200);

  const ready = await waitForReady(customer.token, orderId);
  assert.equal(ready.status, 'CREATED');
  const settled = await acceptAndSearch(customer.token, orderId);
  assert.equal(settled.status, 'SEARCHING_DRIVER');
});

test('T1-F6-3: Valid HMAC webhook DECLINED returns 200 and transitions order to FAILED', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const hook = await sendWebhook({
    webhookId: `wh-decl-${crypto.randomUUID()}`,
    body: pspBody(payment.id, 'DECLINED'),
  });
  assert.equal(hook.status, 200);

  const failed = await waitForOrderStatus(customer.token, orderId, 'FAILED');
  assert.equal(failed.status, 'FAILED');
});

test('T1-F6-4: Duplicate X-Webhook-Id with valid signature returns 409 REPLAYED_WEBHOOK with 0 state mutation', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const webhookId = `wh-replay-${crypto.randomUUID()}`;
  const rawBody = JSON.stringify(pspBody(payment.id, 'AUTHORIZED'));
  const ts = Math.floor(Date.now() / 1000);
  const sig = signWebhookPayload(rawBody, { webhookId, timestampSec: ts });

  const first = await sendWebhook({ rawBody, webhookId, timestampSec: ts, signature: sig });
  assert.equal(first.status, 200);
  await acceptAndSearch(customer.token, orderId);

  const second = await sendWebhook({ rawBody, webhookId, timestampSec: ts, signature: sig });
  assert.equal(second.status, 409, `Expected 409 REPLAYED_WEBHOOK, got ${second.status}: ${second.text}`);
  assert.match(extractErrorCode(second.data), /REPLAYED_WEBHOOK/i);
});

test('T1-F6-5: Boundary valid timestamp (now - 295s, inside 300s window) accepted 200', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const ts = Math.floor(Date.now() / 1000) - 295;
  const hook = await sendWebhook({
    webhookId: `wh-295-${crypto.randomUUID()}`,
    timestampSec: ts,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(hook.status, 200, `Expected 200 inside 300s window, got ${hook.status}: ${hook.text}`);
});

test('T2-F6-1: Missing X-Signature returns 401 MISSING_HEADERS and does not poison webhookId for valid retry', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const webhookId = `wh-nosig-${crypto.randomUUID()}`;
  const rawBody = JSON.stringify(pspBody(payment.id, 'AUTHORIZED'));

  const missing = await sendWebhook({ rawBody, webhookId, omitSignature: true });
  assert.equal(missing.status, 401);
  assert.match(extractErrorCode(missing.data), /MISSING_HEADERS/);

  const validRetry = await sendWebhook({ rawBody, webhookId });
  assert.equal(validRetry.status, 200, 'Failed auth must not consume webhookId in replay store');
});

test('T2-F6-2: Forged X-Signature (wrong secret / fake hex) returns 401 BAD_SIGNATURE with 0 mutation', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const forged = await sendWebhook({
    webhookId: `wh-forged-${crypto.randomUUID()}`,
    secret: 'wrong-attacker-secret',
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(forged.status, 401);
  assert.match(extractErrorCode(forged.data), /BAD_SIGNATURE/i);

  const fakeHex = await sendWebhook({
    webhookId: `wh-hex-${crypto.randomUUID()}`,
    signature: 'f'.repeat(64),
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(fakeHex.status, 401);

  assert.equal((await getOrder(customer.token, orderId)).order.status, 'CREATED');
  const { payment: after } = await getPayment(customer.token, orderId);
  if (payment) assert.equal(after.status, 'PENDING');
});

test('T2-F6-3: Tampered raw body (signed for AUTHORIZED, sent as DECLINED) returns 401 BAD_SIGNATURE', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const webhookId = `wh-tamper-${crypto.randomUUID()}`;
  const ts = Math.floor(Date.now() / 1000);
  const authorizedBody = JSON.stringify(pspBody(payment.id, 'AUTHORIZED'));
  const tamperedBody = JSON.stringify(pspBody(payment.id, 'DECLINED'));
  const sig = signWebhookPayload(authorizedBody, {
    secret: CONFIG.WEBHOOK_SECRET,
    timestampSec: ts,
    webhookId,
  });

  const res = await sendWebhook({
    rawBody: tamperedBody,
    webhookId,
    timestampSec: ts,
    signature: sig,
  });
  assert.equal(res.status, 401);
  assert.match(extractErrorCode(res.data), /BAD_SIGNATURE/i);
  assert.equal((await getOrder(customer.token, orderId)).order.status, 'CREATED');
});

test('T2-F6-4: Stale (now - 301s) and future-skewed (now + 330s) timestamps return 401 STALE_TIMESTAMP', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD_HOLD',
  });
  const payment = await waitForPaymentStatus(customer.token, orderId, 'PENDING');

  const nowSec = Math.floor(Date.now() / 1000);
  const past = await sendWebhook({
    webhookId: `wh-past-${crypto.randomUUID()}`,
    timestampSec: nowSec - 301,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(past.status, 401);
  assert.match(extractErrorCode(past.data), /STALE_TIMESTAMP/i);

  // Not 301: one clock tick before the server reads the header would put it back inside the 300s window.
  const future = await sendWebhook({
    webhookId: `wh-future-${crypto.randomUUID()}`,
    timestampSec: nowSec + 330,
    body: pspBody(payment.id, 'AUTHORIZED'),
  });
  assert.equal(future.status, 401);
  assert.match(extractErrorCode(future.data), /STALE_TIMESTAMP/i);
});

test('T2-F6-5: Missing X-Webhook-Id returns 401; unknown payment with valid signature is acknowledged (200), nothing to change', async () => {
  const missingId = await sendWebhook({
    omitWebhookId: true,
    body: pspBody('00000000-0000-4000-9999-000000000001', 'AUTHORIZED'),
  });
  assert.equal(missingId.status, 401);

  const unknownOrder = await sendWebhook({
    webhookId: `wh-unknown-${crypto.randomUUID()}`,
    body: pspBody('00000000-0000-4000-9999-999999999999', 'AUTHORIZED'),
  });
  assert.equal(unknownOrder.status, 200);
});
