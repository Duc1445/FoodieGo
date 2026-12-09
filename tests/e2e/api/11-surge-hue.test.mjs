import test from 'node:test';
import assert from 'node:assert/strict';
import { loginAccount } from '../helpers/auth.mjs';
import { waitFor } from '../helpers/http.mjs';
import { cancelOrder } from '../helpers/fixtures.mjs';
import {
  DANANG,
  HUE,
  adminToken,
  bookRide,
  demoAction,
  driverTakesOrder,
  quoteRide,
  setBots,
  snapshot,
  waitStatus,
} from '../helpers/live.mjs';

test('T11-11a: peak hour lifts the Da Nang surge above 1.25 within 15 s, peak-end brings it back to 1.00 once the burst orders have timed out', { timeout: 240_000 }, async () => {
  const admin = await adminToken();
  await setBots(admin, DANANG.city, 0);
  try {
    assert.ok([200, 202].includes((await demoAction(admin, 'peak', { city: DANANG.city })).status));
    await waitFor(async () => (await snapshot(admin, DANANG.city)).surge > 1.25, {
      timeoutMs: 15_000,
      intervalMs: 1000,
      label: 'surge > 1.25',
    });
    const customer = await loginAccount('customer1');
    const quote = await quoteRide(customer.token, DANANG.a, DANANG.b);
    assert.equal(quote.status, 200, quote.text);
    assert.ok(quote.data.surgeMultiplier > 1, `quote carries the surge, got ${quote.data.surgeMultiplier}`);
  } finally {
    await demoAction(admin, 'peak-end', { city: DANANG.city });
  }
  await waitFor(async () => Number((await snapshot(admin, DANANG.city)).surge) === 1, {
    // The 150 burst orders stay SEARCHING until their own 120 s search timeout when no drivers are around
    // (this test runs with 0 bots), so the multiplier can only fall once they have failed.
    timeoutMs: 150_000,
    intervalMs: 2000,
    label: 'surge back to 1.00',
  });
});

test('T11-11b: enabling Hue needs no code change: Hue ride is quoted, offered to a Hue driver and never shows in the Da Nang snapshot', { timeout: 120_000 }, async () => {
  const admin = await adminToken();
  const customer = await loginAccount('customer1');
  let orderId;
  try {
    assert.equal((await demoAction(admin, 'city', { id: HUE.city, enabled: true })).status, 200);
    await setBots(admin, HUE.city, 0);
    await setBots(admin, DANANG.city, 0);

    assert.equal((await quoteRide(customer.token, HUE.a, HUE.b)).status, 200);
    const { res, order } = await bookRide(customer.token, HUE.a, HUE.b);
    assert.equal(res.status, 201, res.text);
    orderId = order.id || order.orderId;

    const { offer, acceptRes } = await driverTakesOrder('driver1', orderId, HUE.a);
    assert.equal(offer.cityId, 'hue');
    assert.equal(acceptRes.status, 200, acceptRes.text);
    await waitStatus(orderId, 'ASSIGNED', customer.token);

    const dn = await snapshot(admin, DANANG.city);
    assert.ok(!dn.searching.some((s) => s.orderId === orderId), 'Hue order must not appear in the Da Nang snapshot');
    const hue = await snapshot(admin, HUE.city);
    assert.ok(hue.drivers.some((d) => d.id), 'the Hue driver is in the Hue snapshot');
  } finally {
    if (orderId) await cancelOrder(customer.token, orderId);
    await demoAction(admin, 'city', { id: HUE.city, enabled: false });
  }
});
