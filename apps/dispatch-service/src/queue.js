import fs from 'node:fs';
import { keys } from '@foodiego/realtime';

const lua = (name) => fs.readFileSync(new URL(`./lua/${name}.lua`, import.meta.url), 'utf8');
export const SCRIPTS = Object.fromEntries(
  ['claim', 'reclaim', 'enqueue', 'park', 'offer', 'take', 'free', 'unlock'].map((n) => [
    n,
    lua(n),
  ]),
);
export const offerExpKey = 'gf:offers:exp';
export const stuckKey = (city) => `gf:dispatch:stuck:${city}`;

const NUM = [
  'pickupLat',
  'pickupLng',
  'dropoffLat',
  'dropoffLng',
  'startedAtMs',
  'fareVnd',
  'cashVnd',
  'distanceM',
];

export function parseJob(h) {
  if (!h || !h.orderId) return null;
  const j = { ...h };
  for (const f of NUM) if (j[f] !== undefined) j[f] = Number(j[f]);
  try {
    j.declined = JSON.parse(h.declined || '[]');
  } catch {
    j.declined = [];
  }
  return j;
}

/** Order (internal API shape) or searching-list row -> job fields. */
export function jobFromOrder(o, now = Date.now()) {
  const cash = ['cash', 'cod'].includes(String(o.paymentMethod || '').toLowerCase());
  return {
    orderId: o.orderId ?? o.id,
    cityId: o.cityId,
    serviceType: o.serviceType || 'FOOD',
    pickupLat: o.pickup?.lat,
    pickupLng: o.pickup?.lng,
    dropoffLat: o.dropoff?.lat,
    dropoffLng: o.dropoff?.lng,
    startedAtMs: o.searchStartedAtMs ?? now,
    fareVnd: o.fareVnd ?? o.deliveryFee ?? 0,
    cashVnd: o.cashVnd ?? (cash ? (o.total ?? 0) : 0),
    distanceM: o.distanceM ?? 0,
    restaurantName: o.restaurantName ?? '',
  };
}

export function createQueue(redis, { leaseMs = 2000 } = {}) {
  const q = {
    /** Idempotent: calling twice leaves one job. */
    async enqueue(orderId, job, dueMs = Date.now()) {
      const fields = {
        ...job,
        orderId,
        declined: JSON.stringify(job.declined ?? []),
        leaseOwner: '',
      };
      const flat = Object.entries(fields)
        .filter(([, v]) => v !== undefined && v !== null)
        .flat()
        .map(String);
      return redis.eval(
        SCRIPTS.enqueue,
        2,
        keys.job(orderId),
        keys.dispatchPending,
        orderId,
        dueMs,
        ...flat,
      );
    },
    async claim(instance, now = Date.now(), limit = 6) {
      return redis.eval(
        SCRIPTS.claim,
        2,
        keys.dispatchPending,
        keys.dispatchLeases,
        now,
        instance,
        limit,
        leaseMs,
      );
    },
    /** keep a claimed job leased (only if still leased) */
    extend: (orderId, now = Date.now()) =>
      redis.zadd(keys.dispatchLeases, 'XX', now + leaseMs, orderId),
    /** back to pending, due at dueMs; no-op if the job is gone */
    park: (orderId, dueMs = Date.now()) =>
      redis.eval(
        SCRIPTS.park,
        3,
        keys.job(orderId),
        keys.dispatchPending,
        keys.dispatchLeases,
        orderId,
        dueMs,
      ),
    async remove(orderId) {
      await redis
        .multi()
        .del(keys.job(orderId))
        .zrem(keys.dispatchPending, orderId)
        .zrem(keys.dispatchLeases, orderId)
        .exec();
    },
    reclaimExpired: (now = Date.now()) =>
      redis.eval(SCRIPTS.reclaim, 2, keys.dispatchPending, keys.dispatchLeases, now),
    async getJob(orderId) {
      return parseJob(await redis.hgetall(keys.job(orderId)));
    },
    exists: async (orderId) => (await redis.exists(keys.job(orderId))) === 1,
    async declineFor(orderId, driverId) {
      const j = await q.getJob(orderId);
      if (!j || !j.cityId) return;
      if (!j.declined.includes(driverId))
        await redis.hset(keys.job(orderId), 'declined', JSON.stringify([...j.declined, driverId]));
    },
    /** orderIds of all jobs of a city (pending + leased) */
    async idsForCity(cityId) {
      const ids = [
        ...new Set([
          ...(await redis.zrange(keys.dispatchPending, 0, -1)),
          ...(await redis.zrange(keys.dispatchLeases, 0, -1)),
        ]),
      ];
      if (!ids.length) return [];
      const p = redis.pipeline();
      ids.forEach((id) => p.hget(keys.job(id), 'cityId'));
      const res = await p.exec();
      return ids.filter((_, i) => res[i][1] === cityId);
    },
  };
  return q;
}
