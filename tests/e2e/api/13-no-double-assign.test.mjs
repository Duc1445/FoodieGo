import test from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from '../helpers/http.mjs';
import {
  ACTIVE_STATUSES,
  DANANG,
  adminToken,
  demoAction,
  listAdminOrders,
  orderDriverId,
  startBots,
} from '../helpers/live.mjs';

/** driver_id -> order ids, over orders that are active right now. */
async function activeByDriver(admin) {
  const byDriver = new Map();
  for (const status of ACTIVE_STATUSES) {
    for (const o of await listAdminOrders(admin, { status })) {
      const d = orderDriverId(o);
      if (!d) continue;
      byDriver.set(d, [...(byDriver.get(d) || []), o.id || o.orderId]);
    }
  }
  return byDriver;
}

test('T11-13: 100 orders in parallel for 120 s: no driver holds two active orders at once', { timeout: 300_000 }, async () => {
  const admin = await adminToken();
  await startBots(admin, DANANG.city, 300, 100);
  assert.ok([200, 202].includes((await demoAction(admin, 'burst', { city: DANANG.city, count: 100 })).status));

  let assignedSeen = 0;
  for (let t = 0; t < 120; t += 10) {
    await sleep(10_000);
    const byDriver = await activeByDriver(admin);
    assignedSeen = Math.max(assignedSeen, byDriver.size);
    for (const [driver, orders] of byDriver) {
      assert.equal(orders.length, 1, `driver ${driver} holds ${orders.length} active orders at t=${t + 10}s: ${orders}`);
    }
  }
  assert.ok(assignedSeen > 0, 'dispatch assigned at least one order during the run');
});
