import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ACCOUNTS, CONFIG } from '../helpers/config.mjs';
import {
  buildAlgNoneJwt,
  buildExpiredJwt,
  buildMalformedJwt,
  buildWrongSecretJwt,
  loginAccount,
} from '../helpers/auth.mjs';
import { gw } from '../helpers/http.mjs';
import { pspBody, sendWebhook, signWebhookPayload } from '../helpers/webhook.mjs';
import {
  acceptAndSearch,
  acceptDeliveryForOrder,
  addToCartAndCheckout,
  cancelOrder,
  discoverCatalog,
  getOrder,
  getPayment,
  transitionOrder,
  updateDeliveryStatus,
  waitForOrderStatus,
  waitForPaymentStatus,
} from '../helpers/fixtures.mjs';

const ITERATIONS = Number(process.env.QA07_ITERATIONS || 10);

test(`T4-W03: QA-07 Comprehensive Security Sweep (${ITERATIONS}x across 15 vectors = ${ITERATIONS * 15}+ probes, 0 mutations)`, async () => {
  const customer1 = await loginAccount('customer1');
  const customer2 = await loginAccount('customer2');
  const driver1 = await loginAccount('driver1');
  const merchant1 = await loginAccount('merchant1');
  const catalog = await discoverCatalog();

  // Fixture 1: AUTHORIZED order for webhook forgery checks
  const { orderId: secOrderId } = await addToCartAndCheckout(customer1.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer1.token, secOrderId);

  // Fixture 2: ASSIGNED order for spoofed role & cross-user checks
  const { orderId: spoofOrderId } = await addToCartAndCheckout(customer1.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer1.token, spoofOrderId);
  const { delivery, acceptRes } = await acceptDeliveryForOrder(driver1.token, spoofOrderId);
  if (acceptRes.status >= 400) await transitionOrder(driver1.token, spoofOrderId, 'ASSIGNED');
  await waitForOrderStatus(customer1.token, spoofOrderId, 'ASSIGNED');

  const { payment: secPayment } = await getPayment(customer1.token, secOrderId);
  const snapshot = async () => {
    const o1 = (await getOrder(customer1.token, secOrderId)).order;
    const o2 = (await getOrder(customer1.token, spoofOrderId)).order;
    const p1 = (await getPayment(customer1.token, secOrderId)).payment;
    return JSON.stringify({ s1: o1?.status, s2: o2?.status, p1: p1?.status });
  };
  const baseline = await snapshot();

  // 1. Webhook attack vectors (4 * ITERATIONS probes + ITERATIONS replay probes)
  const nowSec = () => Math.floor(Date.now() / 1000);
  for (let i = 0; i < ITERATIONS; i += 1) {
    const wid1 = `qa07-forged-${i}-${crypto.randomUUID()}`;
    const rForged = await sendWebhook({
      webhookId: wid1,
      secret: 'attacker-wrong-secret',
      body: pspBody(secPayment.id, 'DECLINED'),
    });
    assert.equal(rForged.status, 401);

    const wid2 = `qa07-nosig-${i}-${crypto.randomUUID()}`;
    const rNoSig = await sendWebhook({
      webhookId: wid2,
      omitSignature: true,
      body: pspBody(secPayment.id, 'DECLINED'),
    });
    assert.equal(rNoSig.status, 401);

    const wid3 = `qa07-stale-${i}-${crypto.randomUUID()}`;
    const rStale = await sendWebhook({
      webhookId: wid3,
      timestampSec: nowSec() - 3600,
      body: pspBody(secPayment.id, 'DECLINED'),
    });
    assert.equal(rStale.status, 401);

    const wid4 = `qa07-tamper-${i}-${crypto.randomUUID()}`;
    const ts = nowSec();
    const sigAuth = signWebhookPayload(
      JSON.stringify(pspBody(secPayment.id, 'AUTHORIZED')),
      { webhookId: wid4, timestampSec: ts }
    );
    const rTamper = await sendWebhook({
      rawBody: JSON.stringify(pspBody(secPayment.id, 'DECLINED')),
      webhookId: wid4,
      timestampSec: ts,
      signature: sigAuth,
    });
    assert.equal(rTamper.status, 401);
  }
  assert.equal(await snapshot(), baseline, 'Forged/missing/stale/tampered webhooks must cause 0 mutations');

  // Replay sweep on fresh CARD_HOLD orders
  for (let i = 0; i < Math.max(3, Math.floor(ITERATIONS / 2)); i += 1) {
    const held = await addToCartAndCheckout(customer1.token, {
      menuItemId: catalog.primaryItem.id,
      paymentMethod: 'CARD_HOLD',
    });
    const heldPayment = await waitForPaymentStatus(customer1.token, held.orderId, 'PENDING');
    const wid = `qa07-replay-${i}-${crypto.randomUUID()}`;
    const ts = nowSec();
    const rawBody = JSON.stringify(pspBody(heldPayment.id, 'AUTHORIZED'));
    const sig = signWebhookPayload(rawBody, { webhookId: wid, timestampSec: ts });

    const first = await sendWebhook({ rawBody, webhookId: wid, timestampSec: ts, signature: sig });
    assert.equal(first.status, 200);
    const replay = await sendWebhook({ rawBody, webhookId: wid, timestampSec: ts, signature: sig });
    assert.equal(replay.status, 409);
  }

  // 2. JWT / RBAC / Spoof-strip / CORS / Body-limit sweep
  const spoofHeaders = {
    'X-Actor-Role': 'DRIVER',
    'X-User-Role': 'ADMIN',
    'X-User-Id': ACCOUNTS.customer1.id,
    'X-Internal-Token': CONFIG.INTERNAL_SERVICE_TOKEN,
  };

  for (let i = 0; i < ITERATIONS; i += 1) {
    assert.equal((await gw('GET', '/api/v1/orders')).status, 401);
    assert.equal((await gw('GET', '/api/v1/orders', { token: buildMalformedJwt() })).status, 401);
    assert.equal(
      (await gw('GET', '/api/v1/orders', { token: buildWrongSecretJwt({ id: ACCOUNTS.customer1.id, role: 'customer' }) })).status,
      401
    );
    assert.equal(
      (await gw('GET', '/api/v1/orders', { token: buildExpiredJwt({ id: ACCOUNTS.customer1.id, role: 'customer' }) })).status,
      401
    );
    assert.equal(
      (await gw('GET', '/api/v1/orders', { token: buildAlgNoneJwt({ id: ACCOUNTS.admin.id, role: 'admin' }) })).status,
      401
    );
    assert.equal(
      (
        await gw('POST', '/api/v1/orders/checkout', {
          token: driver1.token,
          headers: { 'Idempotency-Key': `qa07-drv-${i}` },
          body: { cartVersion: 1, addressId: ACCOUNTS.customer1.addressId, paymentMethod: 'CARD' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await gw('POST', '/api/v1/orders/checkout', {
          token: merchant1.token,
          headers: { 'Idempotency-Key': `qa07-merch-${i}` },
          body: { cartVersion: 1, addressId: ACCOUNTS.customer1.addressId, paymentMethod: 'CARD' },
        })
      ).status,
      403
    );
    assert.equal((await cancelOrder(driver1.token, secOrderId)).status, 403);
    assert.equal(
      (
        await transitionOrder(customer1.token, spoofOrderId, 'PICKED_UP', {
          body: { actorRole: 'DRIVER' },
          headers: spoofHeaders,
        })
      ).status,
      403
    );
    const crossRead = await gw('GET', `/api/v1/orders/${secOrderId}`, {
      token: customer2.token,
      headers: spoofHeaders,
    });
    assert.ok(crossRead.status === 403 || crossRead.status === 404);
    const badOrigin = await gw('OPTIONS', '/api/v1/orders', {
      headers: { Origin: CONFIG.DISALLOWED_ORIGIN, 'Access-Control-Request-Method': 'POST' },
    });
    // The browser blocks the call: no allow-origin header, and never '*'.
    assert.equal(badOrigin.headers.get('access-control-allow-origin'), null);
  }
  assert.equal(await snapshot(), baseline, 'All JWT/RBAC/spoof attacks must produce 0 mutations');

  // Oversized payload > 1MB -> 413
  const oversized = await gw('POST', '/api/v1/orders/checkout', {
    token: customer1.token,
    headers: { 'Idempotency-Key': 'qa07-413' },
    body: { pad: 'x'.repeat(1024 * 1024 + 512) },
  });
  assert.equal(oversized.status, 413);

  // Positive control: the assigned driver can still move the order on
  const control = await updateDeliveryStatus(driver1.token, delivery.id, 'picked_up');
  assert.equal(control.status, 200);
  const picked = await waitForOrderStatus(customer1.token, spoofOrderId, 'PICKED_UP');
  assert.equal(picked.status, 'PICKED_UP');
});
