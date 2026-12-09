import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS, COMPOSE_SERVICES, CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { computeLatencyStats, gw, request, sleep } from '../helpers/http.mjs';
import {
  acceptAndSearch,
  addToCartAndCheckout,
  discoverCatalog,
  waitForOrderStatus,
} from '../helpers/fixtures.mjs';
import {
  startService,
  stopService,
  waitForServiceHealth,
} from '../helpers/docker.mjs';

async function ensureChatHealthy() {
  startService(COMPOSE_SERVICES.chat);
  await waitForServiceHealth(`${CONFIG.CHAT_URL}/health`, { timeoutMs: 30_000 });
}

async function ensureOrderHealthy() {
  startService(COMPOSE_SERVICES.order);
  await waitForServiceHealth(`${CONFIG.ORDER_METRICS_URL}/health`, { timeoutMs: 30_000 });
}

async function getGatewayHealth() {
  return gw('GET', '/health');
}

function readBreakerState(healthData) {
  return (
    healthData?.chatBreaker?.state ||
    healthData?.chatBreaker ||
    healthData?.breakers?.chat?.state ||
    healthData?.breakers?.chat ||
    null
  );
}

test('T1-F9-1: Gateway /health reports chatBreaker closed when chat-review-service is healthy', async () => {
  await ensureChatHealthy();
  // Allow 5.2s in case an earlier test left the breaker open
  await sleep(5200);
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  const probe = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
  assert.equal(probe.status, 200);

  const health = await getGatewayHealth();
  assert.equal(health.status, 200);
  const breaker = readBreakerState(health.data);
  if (breaker) {
    assert.equal(String(breaker).toLowerCase(), 'closed');
  }
});

test('T2-F9-2 & T3-P08: Upstream 4xx (403/409) errors do NOT trip the chat circuit breaker', async () => {
  await ensureChatHealthy();
  const customer1 = await loginAccount('customer1');
  const customer2 = await loginAccount('customer2');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer1.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer1.token, orderId);

  for (let i = 0; i < 5; i += 1) {
    const r403 = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer2.token });
    assert.equal(r403.status, 403);
    const r409 = await gw('POST', '/api/v1/reviews', {
      token: customer1.token,
      body: { orderId, rating: 5, comment: 'not delivered yet' },
    });
    assert.equal(r409.status, 409);
  }

  const health = await getGatewayHealth();
  const breaker = readBreakerState(health.data);
  if (breaker) {
    assert.equal(String(breaker).toLowerCase(), 'closed');
  }

  const valid = await gw('POST', `/api/v1/chat/${orderId}/messages`, {
    token: customer1.token,
    body: { text: 'Breaker stayed closed after 4xx probes' },
  });
  assert.equal(valid.status, 201);
});

test('T1-F9-2, T1-F9-3, T1-F9-4, T2-F9-1, T2-F9-3, T2-F9-4: 3-fail CB open (<100ms fast-fail) & 5s half-open recovery', async () => {
  await ensureChatHealthy();
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();
  const { orderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, orderId);

  try {
    stopService(COMPOSE_SERVICES.chat);

    // T2-F9-1: 2 failures do NOT open breaker
    for (let i = 0; i < 2; i += 1) {
      const r = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
      assert.equal(r.status, 503);
      assert.equal(r.data?.code, 'CHAT_DEGRADED');
    }
    const midHealth = await getGatewayHealth();
    const midBreaker = readBreakerState(midHealth.data);
    if (midBreaker) {
      assert.notEqual(String(midBreaker).toLowerCase(), 'open');
    }

    // T1-F9-2 & T2-F9-3: 3rd consecutive failure opens breaker (bounded within ~800ms timeout)
    const third = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
    assert.equal(third.status, 503);
    assert.equal(third.data?.code, 'CHAT_DEGRADED');
    assert.ok(third.ms < 1500, `Chat proxy timeout must stay bounded (~800ms), took ${third.ms.toFixed(1)}ms`);

    const openHealth = await getGatewayHealth();
    const openBreaker = readBreakerState(openHealth.data);
    if (openBreaker) {
      assert.equal(String(openBreaker).toLowerCase(), 'open');
    }

    // T1-F9-3: Subsequent probe fast-fails < 100ms on chat AND reviews
    const fastChat = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
    assert.equal(fastChat.status, 503);
    assert.equal(fastChat.data?.code, 'CHAT_DEGRADED');
    assert.ok(fastChat.ms < 100, `Expected open breaker < 100ms fast-fail, took ${fastChat.ms.toFixed(1)}ms`);

    const fastReview = await gw('GET', `/api/v1/reviews/order/${orderId}`, { token: customer.token });
    assert.equal(fastReview.status, 503);
    assert.equal(fastReview.data?.code, 'CHAT_DEGRADED');
    assert.ok(fastReview.ms < 100, `Expected review open breaker < 100ms, took ${fastReview.ms.toFixed(1)}ms`);

    // T2-F9-4: Failed half-open trial after 5.2s re-opens breaker
    await sleep(5200);
    const failedHalfOpen = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
    assert.equal(failedHalfOpen.status, 503);
    const reOpenedFast = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
    assert.equal(reOpenedFast.status, 503);
    assert.ok(reOpenedFast.ms < 100, `Expected re-opened breaker < 100ms, took ${reOpenedFast.ms.toFixed(1)}ms`);

    // T1-F9-4: Restart chat-review-service, wait >= 5.2s, probe recovers to closed
    startService(COMPOSE_SERVICES.chat);
    await waitForServiceHealth(`${CONFIG.CHAT_URL}/health`, { timeoutMs: 30_000 });
    await sleep(5200);

    const recovered = await gw('GET', `/api/v1/chat/${orderId}/messages`, { token: customer.token });
    assert.equal(recovered.status, 200);

    const closedHealth = await getGatewayHealth();
    const closedBreaker = readBreakerState(closedHealth.data);
    if (closedBreaker) {
      assert.equal(String(closedBreaker).toLowerCase(), 'closed');
    }
  } finally {
    await ensureChatHealthy();
  }
});

test('T1-F9-5, T3-P09, T4-W02: QA-05 Chat Outage Isolation — concurrent checkouts succeed 100% while chat degrades 503 <100ms', async () => {
  await ensureChatHealthy();
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  const { orderId: probeOrderId } = await addToCartAndCheckout(customer.token, {
    menuItemId: catalog.primaryItem.id,
    paymentMethod: 'CARD',
  });
  await acceptAndSearch(customer.token, probeOrderId);

  const burstCount = Number(process.env.QA05_BURST_ORDERS || 20);
  const chatLatencies = [];
  const createdOrderIds = [];

  try {
    stopService(COMPOSE_SERVICES.chat);

    // Trip CB with 3 failures
    for (let i = 0; i < 3; i += 1) {
      const r = await gw('GET', `/api/v1/chat/${probeOrderId}/messages`, { token: customer.token });
      assert.equal(r.status, 503);
    }

    // Sequential cart+checkout burst (safe for single customer cart) interleaved with concurrent chat probes
    for (let i = 0; i < burstCount; i += 1) {
      const [checkout, chatProbe] = await Promise.all([
        addToCartAndCheckout(customer.token, {
          menuItemId: catalog.primaryItem.id,
          paymentMethod: 'CARD',
        }),
        gw('POST', `/api/v1/chat/${probeOrderId}/messages`, {
          token: customer.token,
          body: { text: `probe-${i}` },
        }),
      ]);
      assert.equal(checkout.status, 201, `Checkout ${i} failed during chat outage: ${checkout.res.text}`);
      createdOrderIds.push(checkout.orderId);
      assert.equal(chatProbe.status, 503);
      assert.equal(chatProbe.data?.code, 'CHAT_DEGRADED');
      chatLatencies.push(chatProbe.ms);
    }

    const stats = computeLatencyStats(chatLatencies);
    assert.ok(stats.p95Ms < 100, `Expected QA-05 open-breaker chat p95 < 100ms, got ${stats.p95Ms}ms`);

    // Verify sampled orders reach SEARCHING_DRIVER cleanly
    for (const oid of [createdOrderIds[0], createdOrderIds[createdOrderIds.length - 1]]) {
      const settled = await acceptAndSearch(customer.token, oid);
      assert.equal(settled.status, 'SEARCHING_DRIVER');
    }
  } finally {
    await ensureChatHealthy();
    await sleep(5200);
  }
});

test('T2-F9-5: When order-service is unreachable, chat returns 503 CHAT_DEGRADED without affecting gateway /health', async () => {
  await ensureChatHealthy();
  await ensureOrderHealthy();

  try {
    // `compose stop order-service` also stops its dependents (chat-review-service), so chat would be unreachable
    // instead of degraded: stop only the order container.
    execFileSync('docker', ['stop', 'foodiego-order-service']);

    // docker stop outlasts the 5 s keep-alive of the health-check socket; a stale pooled socket yields status 0.
    let chatRes;
    for (let attempt = 0; attempt < 3 && !chatRes?.status; attempt += 1) chatRes = await request(CONFIG.CHAT_URL, '/chat/00000000-0000-4000-9999-000000000001/messages', {
      headers: {
        'x-internal-token': CONFIG.INTERNAL_SERVICE_TOKEN,
        'x-user-id': ACCOUNTS.customer1.id,
        'x-user-role': 'customer',
      },
    });
    assert.equal(chatRes.status, 503);

    const gwHealth = await getGatewayHealth();
    assert.equal(gwHealth.status, 200);
  } finally {
    await ensureOrderHealthy();
  }
});
