// E4: (a) one driver goes silent mid-trip, (b) 200 bots go silent, (c) Hue switched on with no code change.
// Target: trip not cancelled, replay <= 5,000 ms, Hue runs with no code change and 0 cross-city leaks.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cityWatch, restartGateway } from '../lib/collect.mjs';
import { setFleet, waitOnline } from '../lib/fleet.mjs';
import { createClient } from 'redis';
import { keys } from '../../../packages/realtime/src/index.js';
import { replayBatch, countCrossCity, countIdLeaks } from '../lib/deadzone-math.mjs';
import {
  DANANG, HUE, adminToken, bookRide, demoAction, driverStatus, driverTakesOrder, getOrderRaw, orderDriverId,
  ping, setBots, snapshot, startBots, waitStatus,
} from '../../e2e/helpers/live.mjs';
import { login, loginAccount } from '../../e2e/helpers/auth.mjs';
import { CONFIG, REPO_ROOT } from '../../e2e/helpers/config.mjs';
import { gw, sleep } from '../../e2e/helpers/http.mjs';

const TARGET = { replayMs: 5000 };
const DEAD_ZONE_S = 45;
const REPLAY_POINTS = 15;
const HUE_ORDERS = 50;
const POLL_MS = 5000; // 10 customers polled every 300 ms used up the gateway's 5000/15 min per-IP budget in under 3 min
// Default 2,980 bots + 20 probes = 3,000 drivers; E4_PER_CONTAINER lowers it when the gateway saturates (recorded in the result).
const FLEET = { perContainer: Number(process.env.E4_PER_CONTAINER) || 298, containers: 10 };
const SIM = JSON.parse(readFileSync(join(REPO_ROOT, 'scripts', 'demo', 'data', 'v1', 'sim-accounts.json'), 'utf8'));
const DONE = ['DELIVERED', 'CANCELLED', 'FAILED'];
const MATCHED = ['ASSIGNED', 'PICKED_UP', 'DELIVERED'];

export function plan() {
  return {
    id: 'E4', target: TARGET, deadZoneS: DEAD_ZONE_S, replayPoints: REPLAY_POINTS,
    parts: [
      'a: driver1 takes a ride, PICKED_UP, silent 45 s (order status every 5 s), then a 15-point replay batch, DELIVERED',
      `b: ${FLEET.perContainer * FLEET.containers} bots, demo dead-zone count 20 x ${FLEET.containers} containers = 200 silent for 45 s`,
      `c: demo city hue on, 60 hue bots, ${HUE_ORDERS} rides from 10 bot-cus hue customers, git diff on apps/ and packages/`,
    ],
  };
}

const git = (...a) => execFileSync('git', a, { cwd: REPO_ROOT, encoding: 'utf8' });

// scripts/demo/demo-reset.js truncates users, so perf-dn accounts may be gone: reseed and restart load-01..10 if so.
async function ensureFleet() {
  try { await login('perf-dn-0001@sim.foodiego.vn', CONFIG.DEMO_PASSWORD, { fresh: true }); return; } catch { /* gone */ }
  execFileSync('node', ['tests/perf/seed-drivers.mjs', '--count', '3000', '--containers', '10', '--probes', '20'], { cwd: REPO_ROOT, stdio: 'inherit' });
  const svc = Array.from({ length: FLEET.containers }, (_, i) => `load-${String(i + 1).padStart(2, '0')}`);
  execFileSync('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'tests/perf/docker-compose.perf.yml', 'restart', ...svc], { cwd: REPO_ROOT, stdio: 'inherit' });
}

async function partA(admin, log) {
  await setBots(admin, DANANG.city, 0);
  const customer = await loginAccount('customer1');
  const { res, order } = await bookRide(customer.token, DANANG.a, DANANG.b);
  if (res.status !== 201) throw new Error(`rides: ${res.status} ${res.text}`);
  const orderId = order.id || order.orderId;
  const { token, acceptRes } = await driverTakesOrder('driver1', orderId, DANANG.a);
  if (acceptRes.status !== 200) throw new Error(`accept: ${acceptRes.status} ${acceptRes.text}`);
  await driverStatus(token, orderId, 'PICKED_UP');
  await waitStatus(orderId, 'PICKED_UP', customer.token);
  const t0 = Date.now();
  await ping(token, { ...DANANG.a, recordedAtMs: t0 });
  const statusDuringSilence = new Set();
  while (Date.now() - t0 < DEAD_ZONE_S * 1000) {
    await sleep(5000);
    statusDuringSilence.add(String((await getOrderRaw(customer.token, orderId))?.status).toUpperCase());
  }
  // ~300 m north of the pickup: 15 points in 45 s stays well under the 120 km/h speed check.
  const batch = replayBatch([[DANANG.a.lat, DANANG.a.lng], [DANANG.a.lat + 0.0027, DANANG.a.lng]], REPLAY_POINTS, t0 + DEAD_ZONE_S * 1000, 3000);
  const r0 = Date.now();
  const replay = await ping(token, batch);
  const replayMs = Date.now() - r0;
  log(`E4a replay ${replay.status} in ${replayMs} ms`);
  await driverStatus(token, orderId, 'DELIVERED');
  const done = await waitStatus(orderId, DONE, customer.token, 30_000).catch(() => null);
  return { statusDuringSilence: [...statusDuringSilence], replayStatus: replay.status, replayMs, tripOutcome: done ? String(done.status).toUpperCase() : 'UNKNOWN' };
}

async function partB(admin, log) {
  await setFleet(FLEET.perContainer);
  const onlineAtStart = await waitOnline(admin, FLEET.perContainer * FLEET.containers, 240_000);
  // The snapshot `lost` flag is BUSY-only, so read the last-ping time itself: gf:drv:<id>.ts is written on every accepted
  // ping (apps/location-service/src/ingest.js:40). Stale = online driver in gf:geo:danang silent for > 10 s (LOST_MS).
  const redis = createClient({ url: process.env.REDIS_URL || 'redis://:redis123@localhost:6379' });
  const staleNow = async () => {
    const ids = await redis.zRange(keys.geo(DANANG.city), 0, -1);
    const rows = await Promise.all(ids.map((id) => redis.hmGet(keys.drv(id), ['ts', 'online'])));
    const now = Date.now();
    return rows.filter(([ts, on]) => on !== '0' && Number(ts) > 0 && now - Number(ts) > 10_000).length;
  };
  const res = await demoAction(admin, 'dead-zone', { city: DANANG.city, count: 20, seconds: DEAD_ZONE_S });
  if (res.status !== 202) throw new Error(`dead-zone: ${res.status} ${res.text}`);
  const t0 = Date.now();
  let staleIdlePeak = 0;
  let staleIdleAfter60s;
  try {
    await redis.connect();
    while (Date.now() - t0 < (DEAD_ZONE_S + 5) * 1000) { staleIdlePeak = Math.max(staleIdlePeak, await staleNow()); await sleep(3000); }
    await sleep(Math.max(0, t0 + (DEAD_ZONE_S + 60) * 1000 - Date.now()));
    staleIdleAfter60s = await staleNow();
  } finally { await redis.quit().catch(() => {}); }
  log(`E4b staleIdlePeak ${staleIdlePeak}, after 60 s ${staleIdleAfter60s}`);
  await setBots(admin, DANANG.city, 0).catch(() => {});
  return { botsTarget: FLEET.perContainer * FLEET.containers, onlineAtStart, botsSilenced: 20 * FLEET.containers, staleIdlePeak, staleIdleAfter60s };
}

async function partC(admin, log) {
  // parts A and B polled from this host's IP; reset the in-memory per-IP limiter (5000/15 min) so part C's polling is not refused
  await restartGateway();
  const customers = SIM.customers.filter((c) => c.cityId === 'hue');
  const sessions = await Promise.all(customers.map((c) => login(c.email, CONFIG.DEMO_PASSWORD)));
  const items = [];
  const watch = cityWatch(admin, DANANG.city);
  watch.on('LocationUpdated', (it) => items.push(it));
  const hueDrivers = new Set();
  const hueInDn = new Set(); // Hue driver ids seen in the Da Nang snapshot
  let matched = 0; let wrongDriver = 0; let placed = 0;
  try {
    await demoAction(admin, 'city', { id: 'hue', enabled: true });
    await startBots(admin, 'hue', 60);
    for (let round = 0; placed < HUE_ORDERS; round++) {
      const batch = sessions.slice(0, Math.min(sessions.length, HUE_ORDERS - placed));
      const booked = await Promise.all(batch.map((s) => bookRide(s.token, HUE.a, HUE.b).catch(() => ({ order: null }))));
      placed += batch.length;
      for (const d of (await snapshot(admin, 'hue')).drivers) hueDrivers.add(d.id);
      for (const d of (await snapshot(admin, DANANG.city)).drivers) if (hueDrivers.has(d.id)) hueInDn.add(d.id);
      await Promise.all(booked.map(async (b, i) => {
        const id = b.order?.id || b.order?.orderId;
        if (!id) return;
        const o = await waitStatus(id, MATCHED, batch[i].token, 60_000, POLL_MS).catch(() => null);
        if (!o) return;
        matched += 1;
        const did = orderDriverId(o);
        if (did && !hueDrivers.has(did)) wrongDriver += 1;
        // let the bot finish the trip so the customer can book again; cancel if it takes too long
        const fin = await waitStatus(id, DONE, batch[i].token, 180_000, POLL_MS).catch(() => null);
        if (!fin) await gw('POST', `/api/v1/orders/${id}/cancel`, { token: batch[i].token, body: {} });
      }));
      log(`E4c round ${round}: placed ${placed}, matched ${matched}`);
    }
  } finally {
    watch.stop();
    await setBots(admin, 'hue', 0).catch(() => {});
    await demoAction(admin, 'city', { id: 'hue', enabled: false }).catch(() => {});
    try { git('checkout', 'config/cities.json'); } catch (e) { log(`E4 WARNING: could not restore config/cities.json: ${e.message}`); }
  }
  // diff of the working tree vs HEAD, apps/ and packages/ only (lines of --stat)
  const codeChanges = git('diff', '--stat', 'HEAD', '--', 'apps', 'packages').split('\n').filter(Boolean).length;
  return { orders: HUE_ORDERS, matched, crossCityLeaks: countIdLeaks(items, hueDrivers) + hueInDn.size + countCrossCity(items, DANANG.city) + wrongDriver, codeChanges };
}

export async function run(ctx) {
  const log = ctx.log ?? console.log;
  const admin = ctx.adminTok ?? await adminToken();
  await ensureFleet();
  const a = await partA(admin, log);
  const fleet = await partB(admin, log);
  const hue = await partC(admin, log);
  const met = a.replayMs <= TARGET.replayMs && a.tripOutcome === 'DELIVERED'
    && a.statusDuringSilence.every((s) => s === 'PICKED_UP')
    && hue.crossCityLeaks === 0 && hue.codeChanges === 0 && hue.matched === hue.orders;
  return { target: TARGET, deadZoneS: DEAD_ZONE_S, ...a, replayPoints: REPLAY_POINTS, fleet, hue, met };
}
