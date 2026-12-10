// Collectors: docker stats, Prometheus, the admin live-map WebSocket, clean-start guard.
// Names come from the code: ws query `city` + subprotocol ['bearer', token] (apps/realtime-gateway/src/server.js),
// admin frames {type:'batch', items:[{type:'LocationUpdated', driverId, lat, lng, ...}]}.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CONFIG, REPO_ROOT } from '../../e2e/helpers/config.mjs';
import { listAdminOrders, wsUrl } from '../../e2e/helpers/live.mjs';

const run = promisify(execFile);
const WebSocket = createRequire(path.join(REPO_ROOT, 'apps', 'web', 'package.json'))('ws');

const UNIT_MB = { B: 1 / 1048576, KB: 1 / 1024, KIB: 1 / 1024, MB: 1, MIB: 1, GB: 1024, GIB: 1024 };
const toMb = (s) => {
  const m = /^([\d.]+)\s*([A-Za-z]+)$/.exec(String(s).trim());
  return m ? Number(m[1]) * (UNIT_MB[m[2].toUpperCase()] ?? 0) : 0;
};

export function parseDockerStatsLine(line) {
  const j = JSON.parse(line);
  return {
    name: j.Name,
    cpuPct: parseFloat(j.CPUPerc) || 0,
    memMb: Math.round(toMb(String(j.MemUsage).split('/')[0]) * 10) / 10,
  };
}

/** Sample `docker stats` every intervalMs; stop() returns the per-container summary. */
export function dockerStats(intervalMs = 5000) {
  const acc = new Map();
  let stopped = false;
  let inflight = Promise.resolve();
  const sample = async () => {
    try {
      const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{json .}}']);
      for (const line of stdout.split('\n').filter(Boolean)) {
        const s = parseDockerStatsLine(line);
        const a = acc.get(s.name) ?? { name: s.name, sum: 0, n: 0, cpuPctMax: 0, memMbMax: 0 };
        a.sum += s.cpuPct; a.n += 1;
        a.cpuPctMax = Math.max(a.cpuPctMax, s.cpuPct);
        a.memMbMax = Math.max(a.memMbMax, s.memMb);
        acc.set(s.name, a);
      }
    } catch { /* a missed sample is not fatal */ }
  };
  const tick = () => { if (!stopped) inflight = sample(); };
  tick();
  const timer = setInterval(tick, intervalMs);
  return {
    async stop() {
      stopped = true; clearInterval(timer); await inflight;
      return [...acc.values()].map((a) => ({
        name: a.name, cpuPctAvg: Math.round((a.sum / a.n) * 10) / 10, cpuPctMax: a.cpuPctMax, memMbMax: a.memMbMax,
      }));
    },
  };
}

export async function promQuery(expr) {
  const res = await fetch(`http://localhost:9090/api/v1/query?query=${encodeURIComponent(expr)}`);
  const body = await res.json();
  if (body.status !== 'success') throw new Error(`prometheus: ${JSON.stringify(body)}`);
  return body.data.result.map((r) => ({ metric: r.metric, value: Number(r.value[1]) }));
}

/** Admin frames: LocationUpdated arrives batched, every other city event (OrderStatusChanged...) as a bare frame (realtime-gateway server.js:92-107). */
export function routeFrame(msg, handlers, recv) {
  const items = msg?.type === 'batch' ? msg.items : [msg];
  for (const item of items ?? []) for (const fn of handlers.get(item?.type) ?? []) fn(item, recv);
}

/** Admin socket on a city channel, like the Live Map page. on(type, fn(item, recvMs)). */
export function cityWatch(adminTok, city) {
  const handlers = new Map();
  const ws = new WebSocket(wsUrl({ city }), ['bearer', adminTok]);
  ws.on('message', (raw) => {
    const recv = Date.now();
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    routeFrame(msg, handlers, recv);
  });
  ws.on('error', () => {});
  return {
    on(type, fn) { handlers.set(type, [...(handlers.get(type) ?? []), fn]); },
    stop() { try { ws.close(); } catch { /* closed */ } },
  };
}

export const probeKey = (driverId, lat) => `${driverId}:${Number(lat).toFixed(7)}`;

export function matchProbeLatency(sent, item, recvMs) {
  const t = sent.get(probeKey(item.driverId, item.lat));
  return t === undefined ? null : recvMs - t;
}

export function dirtyReasons({ activeOrders, gitStatusLines }) {
  const out = [];
  const live = activeOrders.filter((o) => ['SEARCHING_DRIVER', 'ASSIGNED', 'PICKED_UP'].includes(String(o.status).toUpperCase()));
  if (live.length) out.push(`${live.length} order(s) still in flight: ${live.map((o) => o.id).join(', ')}`);
  const cities = gitStatusLines.filter((l) => l.includes('config/cities.json'));
  if (cities.length) out.push(`config/cities.json is modified: ${cities.join(' | ')}`);
  return out;
}

export async function assertCleanStart(adminTok) {
  // Filter server-side (query `status`, apps/order-service/src/routes/admin.routes.js:15-26) so history size cannot hide a live order.
  const activeOrders = [];
  for (const status of ['SEARCHING_DRIVER', 'ASSIGNED', 'PICKED_UP']) activeOrders.push(...(await listAdminOrders(adminTok, { status })));
  const gitStatusLines = execFileSync('git', ['status', '--porcelain'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .split('\n').filter(Boolean);
  const reasons = dirtyReasons({ activeOrders, gitStatusLines });
  if (reasons.length) throw new Error(`not a clean start:\n- ${reasons.join('\n- ')}`);
}

/** Restart the gateway so its counters and in-memory state start from zero, then wait for /health. */
export async function restartGateway() {
  execFileSync('docker', ['compose', 'restart', 'gateway'], { cwd: REPO_ROOT, stdio: 'ignore' });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(`${CONFIG.GATEWAY_URL}/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('gateway did not become healthy within 60 s');
}

const GW_REASON = 'reset the in-memory per-IP rate limiter before ';
export const gatewayRestartChange = (id, at = new Date().toISOString()) =>
  ({ key: 'gateway', from: 'running', to: 'restarted', reason: GW_REASON + id, at });

/** Hand-added entries stay; automatic gateway-restart entries are rebuilt from the runs, newest per experiment. */
export function mergeConfigChanges(prev, runs) {
  const hand = (prev ?? []).filter((c) => !(c.key === 'gateway' && String(c.reason).startsWith(GW_REASON)));
  const byReason = new Map();
  for (const r of runs) for (const c of r.configChanges ?? []) byReason.set(c.reason, c);
  return [...hand, ...byReason.values()];
}
