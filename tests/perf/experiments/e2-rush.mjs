// E2: lunch rush with surge and role guard. Target: match (to ASSIGNED) p95 <= 10 s, errors < 1%.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import { percentiles, summarizeStatuses } from '../lib/stats.mjs';
import { stepPerContainer } from '../lib/plan.mjs';
import { cityWatch } from '../lib/collect.mjs';
import { ctlBots, redisUrl, setFleet, waitOnline } from '../lib/fleet.mjs';
import { offerSentAt } from '../lib/dispatch-math.mjs';
import { keys } from '../../../packages/realtime/src/index.js';
import { DANANG, snapshot } from '../../e2e/helpers/live.mjs';
import { gw, unwrap } from '../../e2e/helpers/http.mjs';
import { login, buildWrongSecretJwt } from '../../e2e/helpers/auth.mjs';
import { ACCOUNTS, CONFIG } from '../../e2e/helpers/config.mjs';

const TARGET = { assignedP95Ms: 10_000, errorRate: 0.01 };
const ORDERS = 800;
const EVERY_MS = 375; // 800 rides in 300 s
const DURATION_S = 300;
const CONSTRAINED = { offlineFraction: 0.8, orders: 300, durationS: 60 };
const GIVE_UP_MS = 120_000; // search timeout: an order not ASSIGNED by then counts as unmatched
const GUARD_CALLS = 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HERE = dirname(fileURLToPath(import.meta.url));

export function plan() {
  return {
    id: 'E2', target: TARGET, orders: ORDERS, everyMs: EVERY_MS, durationS: DURATION_S, customers: 40,
    constrained: CONSTRAINED, roleGuard: { callsPerProbe: GUARD_CALLS, probes: ['no-token GET /api/v1/orders', 'customer token accept offer', 'wrong-secret admin JWT snapshot'] },
  };
}

/** Fire `total` ride creations, one every `everyMs`, and track each order from its 201 on. */
async function lane({ total, everyMs, customers, graph, pickRidePoints, watch, redis, trackOffers, log }) {
  const orders = new Map(); // id -> { t0, assignedMs, firstOfferMs }
  const assignedAt = new Map(); // id -> recv ms (an event can beat the 201 response)
  const failed = new Set();
  const codes = [];
  watch.on('OrderStatusChanged', (it, recv) => {
    const to = it.toState ?? it.to;
    if (to === 'ASSIGNED' && !assignedAt.has(it.orderId)) assignedAt.set(it.orderId, recv);
    if (to === 'FAILED') failed.add(it.orderId);
  });
  const poll = trackOffers && setInterval(async () => {
    const open = [...orders].filter(([, o]) => o.firstOfferMs === undefined && Date.now() - o.t0 < GIVE_UP_MS);
    await Promise.all(open.map(async ([id, o]) => {
      const exp = await redis.hGet(keys.offer(id), 'expiresAtMs').catch(() => null);
      if (exp && o.firstOfferMs === undefined) o.firstOfferMs = Math.max(0, offerSentAt(Number(exp)) - o.t0);
    }));
  }, 200);

  const start = Date.now();
  const sends = [];
  for (let i = 0; i < total; i++) {
    await sleep(Math.max(0, start + i * everyMs - Date.now()));
    sends.push((async () => {
      const pts = pickRidePoints(graph, Math.random);
      if (!pts) { codes.push(0); return; }
      // No quote step: createRide builds its own quote (ride.service.js) and the gateway allows 5000 req / 15 min per IP.
      const res = await gw('POST', '/api/v1/rides', { token: customers[i % customers.length], body: { ...pts, paymentMethod: 'cash' } });
      codes.push(res.status);
      if (res.status === 201) { const o = unwrap(res.data); orders.set(o.id ?? o.orderId, { t0: Date.now() }); }
    })());
  }
  await Promise.all(sends);
  const giveUpAt = Date.now() + GIVE_UP_MS;
  while (Date.now() < giveUpAt && [...orders].some(([id, o]) => !assignedAt.has(id) && !failed.has(id) && Date.now() - o.t0 < GIVE_UP_MS)) await sleep(500);
  if (poll) clearInterval(poll);

  const assignedMs = [];
  let unmatched = 0;
  for (const [id, o] of orders) {
    if (assignedAt.has(id)) assignedMs.push(Math.max(0, assignedAt.get(id) - o.t0));
    else if (!failed.has(id)) unmatched++;
  }
  log(`E2 lane: ${orders.size}/${total} created, ${unmatched} unmatched, ${failed.size} failed`);
  return {
    createErrors: summarizeStatuses(codes), failed: failed.size, unmatched,
    firstOfferMs: percentiles([...orders.values()].map((o) => o.firstOfferMs).filter((v) => v !== undefined)),
    assignedMs: percentiles(assignedMs),
    errorRate: (codes.filter((c) => c !== 201).length + failed.size) / total,
  };
}

function sampleSurge(adminTok, t0, out) {
  const timer = setInterval(async () => {
    try { out.push({ t: Math.round((Date.now() - t0) / 1000), multiplier: (await snapshot(adminTok, DANANG.city)).surge }); } catch { /* a missed sample is fine */ }
  }, 3000);
  return () => clearInterval(timer);
}

async function roleGuard() {
  const calls = {
    noToken: () => gw('GET', '/api/v1/orders'),
    customerAccept: () => gw('POST', `/api/v1/dispatch/offers/${crypto.randomUUID()}/accept`, { token: customerTok, body: {} }),
    forgedAdmin: () => gw('GET', `/api/v1/admin/live/snapshot?city=${DANANG.city}`, { token: buildWrongSecretJwt({ id: ACCOUNTS.admin.id, role: 'admin' }) }),
  };
  const customerTok = (await login(ACCOUNTS.customer1.email, ACCOUNTS.customer1.password)).token;
  let refused = 0;
  for (const call of Object.values(calls)) {
    for (let i = 0; i < GUARD_CALLS; i++) if ([401, 403].includes((await call()).status)) refused++;
  }
  return { attempts: GUARD_CALLS * 3, refused };
}

export async function run(ctx) {
  const log = ctx.log ?? console.log;
  const { pickRidePoints } = await import('../../../apps/driver-bot/src/customer-burst.js');
  const { loadRoadGraph } = await import('../../../packages/geo/src/index.js');
  const graph = loadRoadGraph('danang');
  const accounts = JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'scripts', 'demo', 'data', 'v1', 'sim-accounts.json'), 'utf8'));
  const customers = [];
  for (const c of accounts.customers.filter((c) => c.cityId === 'danang').slice(0, 40)) {
    customers.push((await login(c.email, CONFIG.DEMO_PASSWORD)).token);
  }
  const redis = createClient({ url: redisUrl() });
  await redis.connect();
  const watch = cityWatch(ctx.adminTok, DANANG.city);
  const perContainer = stepPerContainer(3000, { containers: 10, probes: 20 });
  const t0 = Date.now();
  try {
    await setFleet(perContainer);
    const onlineAtStart = await waitOnline(ctx.adminTok, 3000, 240_000);

    const surgeTimeline = [];
    const stopSurge = sampleSurge(ctx.adminTok, t0, surgeTimeline);
    const main = await lane({ total: ORDERS, everyMs: EVERY_MS, customers, graph, pickRidePoints, watch, redis, trackOffers: true, log });
    stopSurge();

    // supply-constrained lane: 80% of the drivers go away, then 300 rides in 60 s
    const cT0 = Date.now();
    const cTimeline = [];
    await ctlBots({ cmd: 'peak', city: DANANG.city, fraction: CONSTRAINED.offlineFraction, orders: 0 });
    await sleep(10_000);
    const stopC = sampleSurge(ctx.adminTok, cT0, cTimeline);
    let constrainedLane;
    try {
      constrainedLane = await lane({ total: CONSTRAINED.orders, everyMs: (CONSTRAINED.durationS * 1000) / CONSTRAINED.orders, customers, graph, pickRidePoints, watch, redis, trackOffers: false, log });
    } finally {
      stopC();
      await ctlBots({ cmd: 'peak-end', city: DANANG.city });
    }
    await waitOnline(ctx.adminTok, 3000, 240_000).catch(() => {});

    const guard = await roleGuard();
    const p95 = main.assignedMs.p95;
    const { createErrors, failed, unmatched, firstOfferMs, assignedMs, errorRate } = main;
    return {
      target: TARGET, onlineAtStart, orders: ORDERS, durationS: DURATION_S, createErrors, failed, unmatched, errorRate,
      firstOfferMs, assignedMs, surgeTimeline,
      constrained: {
        offlineFraction: CONSTRAINED.offlineFraction, orders: CONSTRAINED.orders,
        surgeMax: Math.max(1, ...cTimeline.map((s) => s.multiplier)), surgeTimeline: cTimeline,
        assignedMs: constrainedLane.assignedMs,
      },
      roleGuard: guard,
      met: p95 !== null && p95 <= TARGET.assignedP95Ms && errorRate < TARGET.errorRate && unmatched / ORDERS < TARGET.errorRate && guard.refused === guard.attempts,
    };
  } finally {
    watch.stop();
    await redis.quit().catch(() => {});
  }
}
