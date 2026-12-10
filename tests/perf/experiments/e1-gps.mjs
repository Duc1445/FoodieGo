// E1: stepped GPS ramp. Target: >= 1,000 accepted pings/s and live-map p95 <= 2,000 ms.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { percentiles, summarizeStatuses } from '../lib/stats.mjs';
import { stepPerContainer } from '../lib/plan.mjs';
import { dockerStats, promQuery, cityWatch, probeKey } from '../lib/collect.mjs';
import { setFleet, waitOnline } from '../lib/fleet.mjs';
import { DANANG, driverOnlineAt, driverOffline, ping } from '../../e2e/helpers/live.mjs';
import { login } from '../../e2e/helpers/auth.mjs';
import { CONFIG } from '../../e2e/helpers/config.mjs';

const CONTAINERS = 10;
const PROBES = 20;
const TARGET = { acceptedPerS: 1000, mapP95Ms: 2000 };
// first step 120 s, last step 300 s (brief); the middle two use 120 s.
const STEPS = [[500, 120], [1000, 120], [2000, 120], [3000, 300]];
const PING_EVERY_MS = 3000;
const PING = 'route=~".*ping",job="gateway"';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function plan() {
  return {
    id: 'E1', target: TARGET, probes: PROBES,
    steps: STEPS.map(([drivers, durationS]) => ({
      drivers, durationS, perContainer: stepPerContainer(drivers, { containers: CONTAINERS, probes: PROBES }),
    })),
  };
}

/** 20 distinct road-graph nodes: nearest nodes to a 5x5 grid (~330 m) around DANANG.a. */
async function probeSpots() {
  const { loadRoadGraph } = await import('../../../packages/geo/src/index.js');
  const g = loadRoadGraph('danang');
  const idx = new Set();
  for (let k = 0; k < 25 && idx.size < PROBES; k++) {
    idx.add(g.nearestNode(DANANG.a.lat + ((k % 5) - 2) * 0.003, DANANG.a.lng + (Math.floor(k / 5) - 2) * 0.003));
  }
  if (idx.size < PROBES) throw new Error(`only ${idx.size} distinct probe nodes found`);
  return [...idx].map((i) => ({ lat: g.nodes[i][0], lng: g.nodes[i][1] }));
}

const rateNow = async () => (await promQuery(`sum(rate(http_server_requests_total{${PING},status=~"2.."}[30s]))`))[0]?.value ?? 0;

async function statusesOver(durationS) {
  const rows = await promQuery(`sum by (status)(increase(http_server_requests_total{${PING}}[${durationS}s]))`);
  return summarizeStatuses(rows.flatMap((r) => Array(Math.round(r.value)).fill(Number(r.metric.status))));
}

export async function run(ctx) {
  const log = ctx.log ?? console.log;
  const emails = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'out', 'probes.json'), 'utf8'));
  const spots = await probeSpots();
  const probes = [];
  for (let i = 0; i < PROBES; i++) {
    const s = await login(emails[i], CONFIG.DEMO_PASSWORD);
    probes.push({ token: s.token, id: s.user.id, ...spots[i], seq: 0 });
  }
  for (const p of probes) await driverOnlineAt(p.token, p.lat, p.lng);

  const sent = new Map();
  const rtts = [];
  const mapMs = [];
  const watch = cityWatch(ctx.adminTok, 'danang');
  watch.on('LocationUpdated', (item, recv) => {
    const t = sent.get(probeKey(item.driverId, item.lat));
    if (t !== undefined) mapMs.push(recv - t);
  });
  const timers = probes.map((p, i) => {
    let t = null;
    const start = setTimeout(() => {
      t = setInterval(async () => {
        p.seq += 1;
        const lat = p.lat + p.seq * 1e-7;
        const t0 = Date.now();
        sent.set(probeKey(p.id, lat), t0);
        try {
          const r = await ping(p.token, { lat, lng: p.lng, recordedAtMs: t0 });
          if (r.status === 202) rtts.push(Date.now() - t0);
        } catch { /* a failed probe ping is simply not a sample */ }
      }, PING_EVERY_MS);
    }, (i * PING_EVERY_MS) / PROBES);
    return () => { clearTimeout(start); clearInterval(t); };
  });

  const stats = dockerStats(5000);
  const steps = [];
  const timeline = [];
  const t0 = Date.now();
  try {
    for (const [drivers, durationS] of STEPS) {
      const per = stepPerContainer(drivers, { containers: CONTAINERS, probes: PROBES });
      log(`E1 step ${drivers}: ${per} bots per container`);
      await setFleet(per);
      const online = await waitOnline(ctx.adminTok, drivers, 240_000);
      rtts.length = 0; mapMs.length = 0; sent.clear();
      const startS = Math.round((Date.now() - t0) / 1000);
      const end = Date.now() + durationS * 1000;
      while (Date.now() < end) {
        await sleep(Math.min(10_000, Math.max(0, end - Date.now())));
        timeline.push({ t: Math.round((Date.now() - t0) / 1000), acceptedPerS: Math.round(await rateNow()) });
      }
      steps.push({
        drivers, online, durationS, startS, endS: Math.round((Date.now() - t0) / 1000),
        acceptedPerS: Math.round(await rateNow()),
        statuses: await statusesOver(durationS),
        pingRttMs: percentiles(rtts),
        mapLatencyMs: percentiles(mapMs),
      });
      log(`E1 step ${drivers}: ${JSON.stringify(steps.at(-1))}`);
    }
  } finally {
    timers.forEach((stop) => stop());
    watch.stop();
    for (const p of probes) await driverOffline(p.token).catch(() => {});
  }
  const cpuByContainer = await stats.stop();
  const ok = (s) => s.acceptedPerS >= TARGET.acceptedPerS && s.mapLatencyMs.p95 !== null && s.mapLatencyMs.p95 <= TARGET.mapP95Ms;
  const maxSustainedDrivers = Math.max(0, ...steps.filter(ok).map((s) => s.drivers));
  return { target: TARGET, steps, timeline, cpuByContainer, maxSustainedDrivers, met: maxSustainedDrivers === STEPS.at(-1)[0] };
}
