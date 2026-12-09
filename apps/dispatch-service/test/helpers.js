import Redis from 'ioredis-mock';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createDemo } from '../src/demo.js';
import { createSnapshot } from '../src/snapshot.js';
import IORedis from 'ioredis';
import { haversineM } from '@foodiego/geo';
import { keys } from '@foodiego/realtime';
import { createMetrics } from '../src/metrics.js';
import { createQueue } from '../src/queue.js';
import { createMatcher, createWorker } from '../src/matcher.js';
import { createOffers } from '../src/offers.js';
import { createSurge } from '../src/surge.js';
import { createSweepers } from '../src/sweepers.js';
import { createIntake } from '../src/intake.js';

export const T0 = 1_700_000_000_000;
export const CITY = {
  id: 'danang',
  name: 'Da Nang',
  enabled: true,
  center: [16.05, 108.2],
  bbox: [15.9, 16.2, 108, 108.3],
  searchRadiiKm: [2, 5, 8],
  offerTimeoutSec: 15,
  searchTimeoutSec: 120,
  surgeThresholdRatio: 1.5,
  surgeMax: 2.5,
};

export const fakeCities = (list = [CITY]) => ({
  get: (id) => list.find((c) => c.id === id),
  list: () => list,
  enabled: () => list.filter((c) => c.enabled),
  setEnabled(id, v) {
    this.calls.push([id, v]);
    this.get(id).enabled = v;
  },
  calls: [],
});

export async function makeEnv({ orderOverrides = {} } = {}) {
  // TEST_REDIS_URL = a disposable Redis (the db is flushed); otherwise ioredis-mock (Lua via fengari)
  const redis = process.env.TEST_REDIS_URL ? new IORedis(process.env.TEST_REDIS_URL) : new Redis();
  await redis.flushdb();
  const published = [];
  const pub = async (_r, channel, msg) => {
    published.push({ channel, ...msg });
  };
  const calls = [];
  const order = {
    assign: async (...a) => {
      calls.push(['assign', ...a]);
    },
    fail: async (...a) => {
      calls.push(['fail', ...a]);
    },
    requeue: async (...a) => {
      calls.push(['requeue', ...a]);
    },
    flagStuck: async (...a) => {
      calls.push(['flagStuck', ...a]);
    },
    getOrder: async (id) => ({
      id,
      status: 'SEARCHING_DRIVER',
      cityId: 'danang',
      serviceType: 'RIDE',
      pickup: { lat: 16.05, lng: 108.2 },
      dropoff: { lat: 16.06, lng: 108.21 },
      distanceM: 1500,
      deliveryFee: 20000,
      total: 20000,
      paymentMethod: 'cash',
      driverId: 'dX',
    }),
    listSearching: async () => [],
    ...orderOverrides,
  };
  const cities = fakeCities();
  const metrics = createMetrics();
  const queue = createQueue(redis);
  // mock has no GEO commands: brute force over gf:geo:<city> members' lat/lng
  const geoSearch = async (cityId, lat, lng, radiusKm) => {
    const ids = await redis.zrange(keys.geo(cityId), 0, -1);
    const out = [];
    for (const id of ids) {
      const d = await redis.hgetall(keys.drv(id));
      const m = haversineM([lat, lng], [Number(d.lat), Number(d.lng)]);
      if (m <= radiusKm * 1000) out.push([id, m]);
    }
    return out.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  };
  const matcher = createMatcher({ redis, cities, geoSearch });
  const offers = createOffers({ redis, queue, order, cities, metrics, pub, log: { error() {} } });
  const worker = createWorker({ queue, matcher, offers, instance: 'dispatch-1' });
  const surge = createSurge({ redis, queue, cities, metrics, pub });
  const sweepers = createSweepers({ redis, cities, offers, order, metrics, pub });
  const intake = createIntake({ redis, queue, offers, order, log: { error() {} } });

  /** driver near the pickup (16.05, 108.2); dLat offsets ~111 km/deg */
  const addDriver = async (
    id,
    { dLat = 0, status = 'AVAILABLE', ts = T0, online = '1', cityId = 'danang', ...extra } = {},
  ) => {
    const lat = 16.05 + dLat;
    await redis.zadd(keys.geo(cityId), 0, id);
    await redis.hset(keys.drv(id), { lat, lng: 108.2, cityId, ts, online, status, ...extra });
  };
  const job = (orderId = 'o1', extra = {}) => ({
    orderId,
    cityId: 'danang',
    serviceType: 'RIDE',
    pickupLat: 16.05,
    pickupLng: 108.2,
    dropoffLat: 16.06,
    dropoffLng: 108.21,
    startedAtMs: T0,
    fareVnd: 20000,
    cashVnd: 20000,
    distanceM: 1500,
    declined: [],
    ...extra,
  });
  return {
    redis,
    published,
    calls,
    order,
    cities,
    metrics,
    queue,
    matcher,
    offers,
    worker,
    surge,
    sweepers,
    intake,
    addDriver,
    job,
  };
}

const tok = (role, id = 'u1') =>
  'Bearer ' + jwt.sign({ id, role }, process.env.JWT_SECRET || 'supersecretjwtkey');

export async function start({
  demoMode = true,
  exitFn = () => {},
  instance = 'dispatch-1',
  e,
} = {}) {
  e ??= await makeEnv();
  const demo = createDemo({ redis: e.redis, cities: e.cities, instance, exitFn, killDelayMs: 5 });
  const snapshot = createSnapshot({ redis: e.redis, queue: e.queue, cities: e.cities });
  const app = createApp({
    instance,
    offers: e.offers,
    snapshot,
    cities: e.cities,
    demo,
    demoMode,
    metrics: e.metrics,
  });
  const server = await new Promise((r) => {
    const s = app.listen(0, () => r(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, path, role, body) =>
    fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(role ? { authorization: tok(role) } : {}),
      },
      body: body && JSON.stringify(body),
    });
  return {
    e,
    demo,
    call,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
