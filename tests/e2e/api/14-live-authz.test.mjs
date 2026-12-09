import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNTS } from '../helpers/config.mjs';
import { buildMalformedJwt, loginAccount } from '../helpers/auth.mjs';
import { gw } from '../helpers/http.mjs';
import { cancelOrder } from '../helpers/fixtures.mjs';
import {
  DANANG,
  adminToken,
  bookRide,
  driverOnlineAt,
  driverStatus,
  driverTakesOrder,
  ping,
  setBots,
  tokenOf,
  waitStatus,
  wsCloseCode,
  wsUrl,
} from '../helpers/live.mjs';

const me = async (token) => {
  const res = await gw('GET', '/api/v1/location/me', { token });
  assert.equal(res.status, 200, res.text);
  return res.data?.data ?? res.data;
};

test('T11-14a: driver2 cannot move driver1 order through driver-status (403)', { timeout: 120_000 }, async () => {
  await setBots(await adminToken(), DANANG.city, 0);
  const customer = await loginAccount('customer1');
  const { res, order } = await bookRide(customer.token, DANANG.a, DANANG.b);
  assert.equal(res.status, 201, res.text);
  const orderId = order.id || order.orderId;
  try {
    const { acceptRes } = await driverTakesOrder('driver1', orderId, DANANG.a);
    assert.equal(acceptRes.status, 200, acceptRes.text);
    await waitStatus(orderId, 'ASSIGNED', customer.token);

    const d2 = await tokenOf('driver2');
    const hijack = await driverStatus(d2, orderId, 'PICKED_UP');
    assert.equal(hijack.status, 403, hijack.text);
    assert.equal((await waitStatus(orderId, 'ASSIGNED', customer.token, 3000)).status, 'ASSIGNED');

    const asCustomer = await gw('POST', `/api/v1/orders/${orderId}/driver-status`, {
      token: customer.token,
      body: { status: 'PICKED_UP' },
    });
    assert.equal(asCustomer.status, 403);
  } finally {
    await cancelOrder(customer.token, orderId);
  }
});

test('T11-14b: a driverId in the ping body is ignored, the position is written for the sender', async () => {
  const d1 = await tokenOf('driver1');
  const d2 = await tokenOf('driver2');
  await driverOnlineAt(d1, DANANG.a.lat, DANANG.a.lng);
  await driverOnlineAt(d2, DANANG.a.lat, DANANG.a.lng);

  // ~55 m from A: a jump to B (2 km) within milliseconds is a GPS teleport and is dropped by design.
  const near = { lat: DANANG.a.lat + 0.0005, lng: DANANG.a.lng };
  const res = await ping(d2, { ...near, recordedAtMs: Date.now() + 3000, driverId: ACCOUNTS.driver1.id });
  assert.equal(res.status, 202, res.text);

  const m2 = await me(d2);
  const m1 = await me(d1);
  assert.ok(Math.abs(Number(m2.lat) - near.lat) < 1e-6, `driver2 moved next to A, got ${m2.lat}`);
  assert.ok(Math.abs(Number(m1.lat) - DANANG.a.lat) < 1e-6, `driver1 stayed at A, got ${m1.lat}`);
});

test('T11-14c: websocket and snapshot reject missing tokens and wrong roles', async () => {
  const customer1 = await loginAccount('customer1');
  const customer2 = await loginAccount('customer2');
  const driver = await loginAccount('driver1');
  const admin = await adminToken();

  assert.equal(await wsCloseCode(wsUrl({ city: DANANG.city }), undefined), 4401, 'no token');
  assert.equal(await wsCloseCode(wsUrl({ city: DANANG.city }), buildMalformedJwt()), 4401, 'bad token');
  assert.equal(await wsCloseCode(wsUrl({ city: DANANG.city }), customer1.token), 4403, 'customer asking for a city channel');

  // customer2 listens to an order that belongs to customer1
  const { res, order } = await bookRide(customer1.token, DANANG.a, DANANG.b);
  assert.equal(res.status, 201, res.text);
  const orderId = order.id || order.orderId;
  try {
    assert.equal(await wsCloseCode(wsUrl({ orderId }), customer2.token), 4403, "someone else's order");
    assert.equal(await wsCloseCode(wsUrl({ city: DANANG.city }), driver.token), 4403, 'driver asking for a city channel');
  } finally {
    await cancelOrder(customer1.token, orderId);
  }

  const snapPath = `/api/v1/admin/live/snapshot?city=${DANANG.city}`;
  assert.equal((await gw('GET', snapPath)).status, 401);
  assert.equal((await gw('GET', snapPath, { token: driver.token })).status, 403);
  assert.equal((await gw('GET', snapPath, { token: customer1.token })).status, 403);
  const ok = await gw('GET', snapPath, { token: admin });
  assert.equal(ok.status, 200);
  assert.ok(!JSON.stringify(ok.data).includes('@'), 'snapshot carries no customer details');
});
