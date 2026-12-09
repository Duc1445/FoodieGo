import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../helpers/config.mjs';
import { startService, waitForServiceHealth } from '../helpers/docker.mjs';
import { sleep, waitFor } from '../helpers/http.mjs';
import {
  ACTIVE_STATUSES,
  DANANG,
  adminToken,
  demoAction,
  dispatchMetrics,
  listAdminOrders,
  metricSum,
  orderDriverId,
  snapshot,
  startBots,
} from '../helpers/live.mjs';

const createdAtMs = (o) => Date.parse(o.createdAt || o.created_at || 0);

test('T11-03: kill dispatch-1 with 60 orders in flight; dispatch-2 reclaims within 10 s, every order is ASSIGNED or finished within 60 s, none assigned twice', { timeout: 300_000 }, async () => {
  const admin = await adminToken();
  await startBots(admin, DANANG.city, 300, 100);
  try {
    const reclaimsBefore = metricSum(await dispatchMetrics('dispatch-2'), 'dispatch_reclaims_total');
    const t0 = Date.now();
    assert.ok([200, 202].includes((await demoAction(admin, 'burst', { city: DANANG.city, count: 60 })).status));
    await sleep(1500); // let dispatch-1 pick up leases on the new jobs
    const killedAt = Date.now();
    assert.ok([200, 202].includes((await demoAction(admin, 'kill-dispatcher', { instance: 'dispatch-1' })).status));

    await waitFor(
      async () => metricSum(await dispatchMetrics('dispatch-2'), 'dispatch_reclaims_total') > reclaimsBefore,
      { timeoutMs: 10_000, intervalMs: 500, label: 'dispatch-2 reclaims dispatch-1 jobs' }
    );
    assert.ok(Date.now() - killedAt <= 11_000);
    assert.equal((await snapshot(admin, DANANG.city)).dispatchers['dispatch-1'], false);

    await waitFor(
      async () => {
        const open = (await listAdminOrders(admin)).filter(
          (o) => createdAtMs(o) >= t0 && ['CREATED', 'SEARCHING_DRIVER'].includes(String(o.status).toUpperCase())
        );
        return open.length === 0;
      },
      { timeoutMs: 60_000, intervalMs: 3000, label: 'every burst order ASSIGNED or finished' }
    );

    const seen = new Map();
    for (const status of ACTIVE_STATUSES) {
      for (const o of await listAdminOrders(admin, { status })) {
        const d = orderDriverId(o);
        if (d) seen.set(d, [...(seen.get(d) || []), o.id || o.orderId]);
      }
    }
    for (const [driver, orders] of seen) assert.equal(orders.length, 1, `driver ${driver} double-assigned: ${orders}`);
  } finally {
    startService('dispatch-1');
    await waitForServiceHealth(`${CONFIG.DISPATCH_URL}/health`, { timeoutMs: 60_000 }).catch(() => {});
  }
});
