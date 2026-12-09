import test from 'node:test';
import assert from 'node:assert/strict';
import { loginAccount } from '../helpers/auth.mjs';
import { sleep } from '../helpers/http.mjs';
import {
  DANANG,
  adminToken,
  bookRide,
  driverStatus,
  driverTakesOrder,
  ping,
  setBots,
  waitStatus,
  wsUrl,
  wsWatch,
} from '../helpers/live.mjs';

test('T11-12: a driver on a trip goes silent for 45 s, admin sees DriverConnectionLost, the 15-point replay is accepted and the order survives', { timeout: 180_000 }, async () => {
  const admin = await adminToken();
  await setBots(admin, DANANG.city, 0);
  const customer = await loginAccount('customer1');
  const watcher = wsWatch(wsUrl({ city: DANANG.city }), admin);
  try {
    await watcher.ready();
    const { res, order } = await bookRide(customer.token, DANANG.a, DANANG.b);
    assert.equal(res.status, 201, res.text);
    const orderId = order.id || order.orderId;
    const { token: driverToken, acceptRes } = await driverTakesOrder('driver1', orderId, DANANG.a);
    assert.equal(acceptRes.status, 200, acceptRes.text);
    assert.equal((await driverStatus(driverToken, orderId, 'PICKED_UP')).status, 200);
    await waitStatus(orderId, 'PICKED_UP', customer.token);

    // Last live ping, then silence (dead zone).
    const t0 = Date.now();
    assert.equal((await ping(driverToken, { ...DANANG.a, recordedAtMs: t0 })).status, 202);
    await sleep(45_000);

    // Replay: 15 points, 3 s apart (about 20 m each, far below 120 km/h), timestamps inside the silent window.
    const pings = Array.from({ length: 15 }, (_, i) => ({
      lat: DANANG.a.lat + (i + 1) * 0.00018,
      lng: DANANG.a.lng,
      recordedAtMs: t0 + (i + 1) * 3000,
    }));
    const replay = await ping(driverToken, { pings });
    assert.equal(replay.status, 202, replay.text);
    const body = replay.data?.data ?? replay.data;
    assert.ok(body.accepted >= 14, `accepted ${body.accepted}, dropped ${body.dropped}`);

    const lost = watcher.messages.find((m) => m.type === 'DriverConnectionLost' && m.orderId === orderId);
    assert.ok(lost, 'admin channel got DriverConnectionLost for the trip');
    assert.equal((await waitStatus(orderId, 'PICKED_UP', customer.token, 5000)).status, 'PICKED_UP');

    assert.equal((await driverStatus(driverToken, orderId, 'DELIVERED')).status, 200);
    await waitStatus(orderId, 'DELIVERED', customer.token);
  } finally {
    watcher.stop();
  }
});
