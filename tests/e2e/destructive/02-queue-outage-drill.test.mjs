import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPOSE_SERVICES, CONFIG } from '../helpers/config.mjs';
import { loginAccount } from '../helpers/auth.mjs';
import { sleep } from '../helpers/http.mjs';
import {
  acceptAndSearch,
  addToCartAndCheckout,
  discoverCatalog,
  getOrder,
  waitForReady,
} from '../helpers/fixtures.mjs';
import {
  startService,
  stopService,
  waitForServiceHealth,
} from '../helpers/docker.mjs';

test('T4-W06a: Queue outage drill — stop payment-service, checkout 201 (CREATED), restart -> ready (AUTHORIZED+RESERVED) -> merchant accept -> SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  try {
    stopService(COMPOSE_SERVICES.payment);

    const checkout = await addToCartAndCheckout(customer.token, {
      menuItemId: catalog.primaryItem.id,
      paymentMethod: 'CARD',
    });
    assert.equal(checkout.status, 201, `Checkout must succeed even when payment-service is down, got ${checkout.status}`);

    await sleep(400);
    const { order: paused } = await getOrder(customer.token, checkout.orderId);
    assert.equal(paused.status, 'CREATED');

    startService(COMPOSE_SERVICES.payment);
    await waitForServiceHealth(`${CONFIG.PAYMENT_URL}/health`, { timeoutMs: 30_000 });

    const ready = await waitForReady(customer.token, checkout.orderId, { timeoutMs: 25_000 });
    assert.equal(ready.status, 'CREATED');
    const settled = await acceptAndSearch(customer.token, checkout.orderId);
    assert.equal(settled.status, 'SEARCHING_DRIVER');
  } finally {
    startService(COMPOSE_SERVICES.payment);
    await waitForServiceHealth(`${CONFIG.PAYMENT_URL}/health`, { timeoutMs: 30_000 });
  }
});

test('T4-W06b: Queue outage drill — stop inventory-service, checkout 201 (CREATED), restart -> ready (AUTHORIZED+RESERVED) -> merchant accept -> SEARCHING_DRIVER', async () => {
  const customer = await loginAccount('customer1');
  const catalog = await discoverCatalog();

  try {
    stopService(COMPOSE_SERVICES.inventory);

    const checkout = await addToCartAndCheckout(customer.token, {
      menuItemId: catalog.primaryItem.id,
      paymentMethod: 'CARD',
    });
    assert.equal(checkout.status, 201, `Checkout must succeed even when inventory-service is down, got ${checkout.status}`);

    await sleep(400);
    const { order: paused } = await getOrder(customer.token, checkout.orderId);
    assert.equal(paused.status, 'CREATED');

    startService(COMPOSE_SERVICES.inventory);
    await waitForServiceHealth(`${CONFIG.INVENTORY_URL}/health`, { timeoutMs: 30_000 });

    const ready = await waitForReady(customer.token, checkout.orderId, { timeoutMs: 25_000 });
    assert.equal(ready.status, 'CREATED');
    const settled = await acceptAndSearch(customer.token, checkout.orderId);
    assert.equal(settled.status, 'SEARCHING_DRIVER');
  } finally {
    startService(COMPOSE_SERVICES.inventory);
    await waitForServiceHealth(`${CONFIG.INVENTORY_URL}/health`, { timeoutMs: 30_000 });
  }
});
