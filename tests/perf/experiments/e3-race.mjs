// E3: 150 concurrent rides, then dispatch-1 is killed. Target: reclaim <= 10 s, all settled <= 60 s, no double assignment.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stepPerContainer } from '../lib/plan.mjs';
import { resetAndReseed, setFleet, waitOnline } from '../lib/fleet.mjs';
import { restartGateway } from '../lib/collect.mjs';
import { maxDriversWithTwoActive, doubleAssignedOrders } from '../lib/dispatch-math.mjs';
import { DANANG, adminToken, demoAction, dispatchMetrics, listAdminOrders, metricSum } from '../../e2e/helpers/live.mjs';
import { gw, unwrap } from '../../e2e/helpers/http.mjs';
import { login, clearAuthCache } from '../../e2e/helpers/auth.mjs';
import { startService, waitForServiceHealth } from '../../e2e/helpers/docker.mjs';
import { CONFIG } from '../../e2e/helpers/config.mjs';

const TARGET = { reclaimMs: 10_000, settleS: 60 };
const ORDERS = 150;
const KILL_AFTER_MS = 3000;
const SETTLED = ['ASSIGNED', 'PICKED_UP', 'DELIVERED', 'CANCELLED', 'FAILED'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HERE = dirname(fileURLToPath(import.meta.url));

export function plan() {
  return { id: 'E3', target: TARGET, orders: ORDERS, killAfterMs: KILL_AFTER_MS, kill: 'dispatch-1', setup: 'pnpm demo:reset, reseed 3000 drivers, restart load-01..10' };
}

export async function run(ctx) {
  const log = ctx.log ?? console.log;
  const { pickRidePoints } = await import('../../../apps/driver-bot/src/customer-burst.js');
  const { loadRoadGraph } = await import('../../../packages/geo/src/index.js');
  const graph = loadRoadGraph('danang');

  // demo:reset wipes users: reseed the perf drivers, restart the bots, then log in again with fresh tokens.
  log('E3: demo reset and reseed');
  resetAndReseed();
  clearAuthCache();
  const admin = await adminToken();
  await setFleet(stepPerContainer(3000, { containers: 10, probes: 20 }));
  const onlineAtStart = await waitOnline(admin, 3000, 240_000);
  await restartGateway();

  const accounts = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'scripts', 'demo', 'data', 'v1', 'sim-accounts.json'), 'utf8'));
  const tokens = [];
  for (const c of accounts.customers.filter((c) => c.cityId === 'danang').slice(0, 40)) tokens.push((await login(c.email, CONFIG.DEMO_PASSWORD)).token);

  // compose restarts an exited container within a second; keep dispatch-1 dead (same trick as tests/e2e/destructive/03-dispatcher-failover)
  execFileSync('docker', ['update', '--restart=no', 'foodiego-dispatch-1']);
  const timeline = [];
  const t0 = Date.now();
  const mark = (event) => timeline.push({ t: Date.now() - t0, event });
  try {
    const reclaimsBefore = metricSum(await dispatchMetrics('dispatch-2'), 'dispatch_reclaims_total');
    const mine = new Set();
    mark('orders-start');
    await Promise.all(Array.from({ length: ORDERS }, async (_, i) => {
      const pts = pickRidePoints(graph, Math.random);
      const res = await gw('POST', '/api/v1/rides', { token: tokens[i % tokens.length], body: { ...pts, paymentMethod: 'cash' } });
      if (res.status === 201) { const o = unwrap(res.data); mine.add(o.id ?? o.orderId); }
    }));
    mark(`orders-created ${mine.size}/${ORDERS}`);
    const createdAt = Date.now();

    await sleep(KILL_AFTER_MS);
    const killedAt = Date.now();
    const kill = await demoAction(admin, 'kill-dispatcher', { instance: 'dispatch-1' });
    if (![200, 202].includes(kill.status)) throw new Error(`kill-dispatcher: ${kill.status} ${kill.text}`);
    mark('kill-dispatcher dispatch-1');

    const samples = [];
    let reclaimMs = null;
    let settledWithinS = null;
    let lastSample = 0;
    let finalStates = {};
    while (settledWithinS === null && Date.now() - createdAt < 120_000) {
      if (reclaimMs === null) {
        try {
          if (metricSum(await dispatchMetrics('dispatch-2'), 'dispatch_reclaims_total') > reclaimsBefore) {
            reclaimMs = Date.now() - killedAt;
            mark('dispatch-2 reclaimed');
          }
        } catch { /* docker exec hiccup: try again next tick */ }
      }
      if (Date.now() - lastSample >= 1000) {
        lastSample = Date.now();
        const rows = (await listAdminOrders(admin)).filter((o) => mine.has(o.id ?? o.orderId))
          .map((o) => ({ id: o.id ?? o.orderId, driverId: o.driverId ?? o.driver_id, status: String(o.status).toUpperCase() }));
        samples.push(rows);
        finalStates = rows.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
        if (rows.length === mine.size && rows.every((r) => SETTLED.includes(r.status))) {
          settledWithinS = Math.round((Date.now() - createdAt) / 100) / 10;
          mark('all settled');
        }
      }
      await sleep(250);
    }
    const double = doubleAssignedOrders(samples);
    return {
      target: TARGET, onlineAtStart, orders: ORDERS, killAtMs: killedAt - t0, reclaimMs, settledWithinS,
      doubleAssignedOrders: double, maxDriversWithTwoActive: maxDriversWithTwoActive(samples), finalStates, timeline,
      met: mine.size === ORDERS && reclaimMs !== null && reclaimMs <= TARGET.reclaimMs
        && settledWithinS !== null && settledWithinS <= TARGET.settleS && double === 0,
    };
  } finally {
    execFileSync('docker', ['update', '--restart=unless-stopped', 'foodiego-dispatch-1']);
    startService('dispatch-1');
    await waitForServiceHealth(`${CONFIG.DISPATCH_URL}/health`, { timeoutMs: 60_000 }).catch(() => {});
  }
}
