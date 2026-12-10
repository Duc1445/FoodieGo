import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ACCOUNTS, CONFIG, REPO_ROOT } from './config.mjs';
import { loginAccount } from './auth.mjs';
import { gw, request, sleep, unwrap, waitFor } from './http.mjs';

// `ws` is not a dependency of tests/e2e; resolve it from the web app, which already has it installed.
const requireFromWeb = createRequire(path.join(REPO_ROOT, 'apps', 'web', 'package.json'));
const WebSocket = requireFromWeb('ws');

export const DANANG = {
  city: 'danang',
  a: { lat: 16.0544, lng: 108.2022 },
  b: { lat: 16.0678, lng: 108.2208 },
};
export const HUE = {
  city: 'hue',
  a: { lat: 16.4637, lng: 107.5909 },
  b: { lat: 16.47, lng: 107.599 },
};

export const HUMAN_DRIVER_KEYS = ['driver1', 'driver2', 'driver3'];
const HUMAN_IDS = new Set(HUMAN_DRIVER_KEYS.map((k) => ACCOUNTS[k].id));

export async function adminToken() {
  return (await loginAccount('admin')).token;
}

export async function tokenOf(key) {
  return (await loginAccount(key)).token;
}

export async function snapshot(adminTok, city) {
  const res = await gw('GET', `/api/v1/admin/live/snapshot?city=${city}`, { token: adminTok });
  if (res.status !== 200) throw new Error(`snapshot ${city}: ${res.status} ${res.text}`);
  return unwrap(res.data);
}

export function demoAction(adminTok, action, body = {}) {
  return gw('POST', `/api/v1/admin/live/demo/${action}`, { token: adminTok, body });
}

/** Set the bot count of a city (needs DEMO_MODE). With n=0 also waits until no bot driver is left online. */
export async function setBots(adminTok, city, n) {
  const res = await demoAction(adminTok, 'bots', { city, count: n });
  if (![200, 202].includes(res.status)) throw new Error(`demo/bots ${city}=${n}: ${res.status} ${res.text}`);
  if (n === 0) {
    await waitFor(
      async () => {
        const snap = await snapshot(adminTok, city);
        return snap.drivers.every((d) => HUMAN_IDS.has(d.id) || d.status === 'OFFLINE');
      },
      { timeoutMs: 40_000, intervalMs: 1000, label: `no bots online in ${city}` }
    );
  }
  return res;
}

export const ping = (driverToken, body) =>
  gw('POST', '/api/v1/location/ping', { token: driverToken, body });

/** online, then one ping at the given point. */
export async function driverOnlineAt(driverToken, lat, lng) {
  // offline -> online resets the server's speed baseline: a driver reappearing across town is not a GPS teleport.
  await driverOffline(driverToken);
  const on = await gw('POST', '/api/v1/location/online', { token: driverToken, body: {} });
  if (on.status !== 200) throw new Error(`location/online: ${on.status} ${on.text}`);
  const p = await ping(driverToken, { lat, lng, recordedAtMs: Date.now() });
  if (p.status !== 202) throw new Error(`location/ping: ${p.status} ${p.text}`);
  return p;
}

export const driverOffline = (driverToken) =>
  gw('POST', '/api/v1/location/offline', { token: driverToken, body: {} });

/** Take every human driver except `exceptKey` offline so offers land on the driver a test controls. */
export async function onlyDriverOnline(exceptKey) {
  for (const key of HUMAN_DRIVER_KEYS) {
    if (key !== exceptKey) await driverOffline(await tokenOf(key));
  }
}

export async function currentOffer(driverToken) {
  const res = await gw('GET', '/api/v1/dispatch/offers/current', { token: driverToken });
  return res.status === 200 ? (res.data?.data ?? null) : null;
}

/** Poll offers/current until an offer (for orderId, if given) shows up. Keeps the driver's presence fresh. */
export async function waitForOffer(driverToken, orderId, timeoutMs = 20_000, at) {
  let last = 0;
  return waitFor(
    async () => {
      if (at && Date.now() - last > 10_000) {
        last = Date.now();
        await ping(driverToken, { lat: at.lat, lng: at.lng, recordedAtMs: Date.now() });
      }
      const offer = await currentOffer(driverToken);
      if (offer && orderId && offer.orderId !== orderId) {
        // Leftover order from an earlier test: decline it so dispatch moves on to the order under test.
        await gw('POST', `/api/v1/dispatch/offers/${offer.orderId}/decline`, { token: driverToken, body: {} });
        return false;
      }
      return offer && (!orderId || offer.orderId === orderId) ? offer : false;
    },
    { timeoutMs, intervalMs: 500, label: `offer${orderId ? ` for ${orderId}` : ''}` }
  );
}

export const acceptOffer = (driverToken, orderId) =>
  gw('POST', `/api/v1/dispatch/offers/${orderId}/accept`, { token: driverToken, body: {} });

export const driverStatus = (driverToken, orderId, status) =>
  gw('POST', `/api/v1/orders/${orderId}/driver-status`, { token: driverToken, body: { status } });

export async function getOrderRaw(token, orderId) {
  const res = await gw('GET', `/api/v1/orders/${orderId}`, { token });
  return res.status === 200 ? unwrap(res.data) : null;
}

export async function waitStatus(orderId, status, token, timeoutMs = 20_000, intervalMs = 300) {
  const targets = Array.isArray(status) ? status : [status];
  return waitFor(
    async () => {
      const o = await getOrderRaw(token, orderId);
      return o && targets.includes(String(o.status).toUpperCase()) ? o : false;
    },
    { timeoutMs, intervalMs, label: `order ${orderId} in [${targets.join(',')}]` }
  );
}

/**
 * A BUSY driver is never offered new work. Tests that stop mid-trip leave the driver on an old order,
 * so the next test clears it the way an admin would: resolve the stale order as CANCELLED.
 */
export async function releaseDriverFromStaleOrder(driverToken) {
  const me = await gw('GET', '/api/v1/location/me', { token: driverToken });
  const orderId = me.data?.data?.orderId || me.data?.orderId;
  const phase = me.data?.data?.phase || me.data?.phase;
  if (!orderId) return false;
  if (phase === 'PICKED_UP') {
    await gw('POST', `/api/v1/admin/orders/${orderId}/resolve`, {
      token: await adminToken(),
      body: { action: 'CANCELLED', reason: 'e2e cleanup of a previous test' },
    });
  } else {
    // ASSIGNED: the driver gives the order back, then its customer cancels it so nobody is offered it again.
    await gw('POST', `/api/v1/dispatch/orders/${orderId}/release`, { token: driverToken, body: {} });
    await gw('POST', `/api/v1/orders/${orderId}/cancel`, { token: await tokenOf('customer1'), body: {} });
  }
  await sleep(1500);
  return true;
}

/** Driver at the pickup point -> offer -> accept. Returns { offer, acceptRes }. */
export async function driverTakesOrder(driverKey, orderId, pickup, { timeoutMs = 20_000 } = {}) {
  const token = await tokenOf(driverKey);
  await onlyDriverOnline(driverKey);
  await releaseDriverFromStaleOrder(token);
  await driverOnlineAt(token, pickup.lat, pickup.lng);
  const offer = await waitForOffer(token, orderId, timeoutMs, pickup);
  const acceptRes = await acceptOffer(token, orderId);
  return { token, offer, acceptRes };
}

// ---- rides -------------------------------------------------------------------------------

export function quoteRide(customerToken, pickup, dropoff) {
  return gw('POST', '/api/v1/rides/quote', { token: customerToken, body: { pickup, dropoff } });
}

export async function bookRide(customerToken, pickup, dropoff) {
  const q = await quoteRide(customerToken, pickup, dropoff);
  if (q.status !== 200) throw new Error(`rides/quote: ${q.status} ${q.text}`);
  const quote = unwrap(q.data);
  const res = await gw('POST', '/api/v1/rides', {
    token: customerToken,
    body: { quoteId: quote.quoteId, pickup, dropoff, paymentMethod: 'cash' },
  });
  return { quote, res, order: res.status === 201 ? unwrap(res.data) : null };
}

// ---- admin orders ------------------------------------------------------------------------

export async function listAdminOrders(adminTok, { status, maxPages = 10 } = {}) {
  const all = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await gw('GET', `/api/v1/admin/orders?limit=100&page=${page}${status ? `&status=${status}` : ''}`, {
      token: adminTok,
    });
    if (res.status !== 200) throw new Error(`admin/orders: ${res.status} ${res.text}`);
    const rows = unwrap(res.data);
    const list = Array.isArray(rows) ? rows : rows?.orders || rows?.items || [];
    all.push(...list);
    if (list.length < 100) break;
  }
  return all;
}

export const orderDriverId = (o) => o.driverId || o.driver_id || null;
export const ACTIVE_STATUSES = ['ASSIGNED', 'PICKED_UP'];

// ---- metrics -----------------------------------------------------------------------------

/** Sum of one Prometheus metric (all label sets) from a /metrics text body. */
export function metricSum(text, name) {
  let sum = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || !line.startsWith(name)) continue;
    const rest = line.slice(name.length);
    if (rest[0] !== '{' && rest[0] !== ' ') continue;
    sum += Number(line.trim().split(/\s+/).pop()) || 0;
  }
  return sum;
}

/** Raise the bot count of a city and wait until at least `min` bot drivers show up online. */
export async function startBots(adminTok, city, n, min = Math.floor(n / 2), timeoutMs = 90_000) {
  await setBots(adminTok, city, n);
  await waitFor(
    async () => {
      const snap = await snapshot(adminTok, city);
      return snap.drivers.filter((d) => !HUMAN_IDS.has(d.id) && d.status !== 'OFFLINE').length >= min;
    },
    { timeoutMs, intervalMs: 2000, label: `>=${min} bots online in ${city}` }
  );
}

/** /metrics text of a dispatch instance (dispatch-1 is published on DISPATCH_URL, dispatch-2 only inside Docker). */
export async function dispatchMetrics(instance) {
  if (instance === 'dispatch-1') {
    const res = await request(CONFIG.DISPATCH_URL, '/metrics');
    if (res?.status === 200) return res.text;
  }
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', instance, 'wget', '-qO-', 'http://localhost:3008/metrics'],
    { cwd: CONFIG.COMPOSE_PROJECT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
}

// ---- websocket ---------------------------------------------------------------------------

export function wsUrl(params = {}) {
  const qs = new URLSearchParams(params).toString();
  return `${CONFIG.REALTIME_URL}/ws${qs ? `?${qs}` : ''}`;
}

/** Open a socket (JWT in the 'bearer' subprotocol, never the URL) and collect JSON messages for `ms`. */
export function wsCollect(url, ms, token) {
  return new Promise((resolve) => {
    const messages = [];
    const out = { messages, opened: false, closeCode: null };
    const ws = token ? new WebSocket(url, ['bearer', token]) : new WebSocket(url);
    const done = () => {
      try { ws.close(); } catch { /* already closed */ }
      resolve(out);
    };
    const timer = setTimeout(done, ms);
    ws.on('open', () => { out.opened = true; });
    ws.on('message', (raw) => {
      try { messages.push(JSON.parse(raw.toString())); } catch { /* ignore non-JSON */ }
    });
    ws.on('error', () => {});
    ws.on('close', (code) => {
      out.closeCode = code;
      clearTimeout(timer);
      resolve(out);
    });
  });
}

/** Close code the server answers with (4401/4403), or null if it stayed open for `ms`. */
export async function wsCloseCode(url, token, ms = 5000) {
  return (await wsCollect(url, ms, token)).closeCode;
}

/** Keep a socket open in the background; stop() returns what it saw. */
export function wsWatch(url, token) {
  const messages = [];
  const ws = new WebSocket(url, ['bearer', token]);
  ws.on('message', (raw) => {
    try { messages.push(JSON.parse(raw.toString())); } catch { /* ignore */ }
  });
  ws.on('error', () => {});
  return {
    messages,
    ready: () => waitFor(() => ws.readyState === WebSocket.OPEN, { timeoutMs: 8000, intervalMs: 100, label: 'ws open' }),
    stop: () => { try { ws.close(); } catch { /* ignore */ } return messages; },
  };
}

export { sleep };
