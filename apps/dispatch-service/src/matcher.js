import { keys } from '@foodiego/realtime';
import { SCRIPTS } from './queue.js';

export const PRESENT_MS = 30_000; // same rule as location-service "isPresent" (not imported across apps)
export const isPresent = (d, now) => d && d.online !== '0' && now - Number(d.ts || 0) <= PRESENT_MS;

export function radiusFor(startedAtMs, now, radii = [2, 5, 8], stepSec = 40) {
  const step = Math.floor(Math.max(0, now - startedAtMs) / (stepSec * 1000));
  return radii[Math.min(step, radii.length - 1)];
}

export async function geoSearchRedis(redis, cityId, lat, lng, radiusKm) {
  return redis.call(
    'GEOSEARCH',
    keys.geo(cityId),
    'FROMLONLAT',
    lng,
    lat,
    'BYRADIUS',
    radiusKm,
    'km',
    'ASC',
    'COUNT',
    50,
  );
}

/** Picks and LOCKS the nearest eligible driver for the job, or returns null. */
export function createMatcher({
  redis,
  cities,
  geoSearch = (c, la, ln, r) => geoSearchRedis(redis, c, la, ln, r),
}) {
  return {
    cities,
    async match(job, now = Date.now()) {
      const radii = cities.get(job.cityId)?.searchRadiiKm;
      const radius = radiusFor(job.startedAtMs, now, radii);
      const ids = await geoSearch(job.cityId, job.pickupLat, job.pickupLng, radius);
      for (const id of ids) {
        if (job.declined.includes(id)) continue;
        const d = await redis.hgetall(keys.drv(id));
        if (d.status !== 'AVAILABLE' || d.cityId !== job.cityId || !isPresent(d, now)) continue;
        const ok = await redis.set(keys.lockDrv(id), job.orderId, 'PX', 20000, 'NX');
        if (!ok) continue; // being offered another order
        // Re-check under the lock: an accept may have set BUSY between our read and the lock.
        if ((await redis.hget(keys.drv(id), 'status')) !== 'AVAILABLE') {
          await redis.eval(SCRIPTS.unlock, 1, keys.lockDrv(id), job.orderId);
          continue;
        }
        return id;
      }
      return null;
    },
  };
}

/** The 200 ms loop body: claim jobs, then offer / park / time out each one. */
export function createWorker({ queue, matcher, offers, instance, limit = 6, retryMs = 2000 }) {
  async function processJob(orderId, now) {
    const job = await queue.getJob(orderId);
    if (!job) return queue.remove(orderId); // already gone
    // A job with no city can never be matched: fail the (fenced) order instead of dropping it silently,
    // otherwise it stays SEARCHING_DRIVER in the DB and reconcile re-enqueues it on every restart.
    if (!job.cityId) return offers.failNoDriver(job, 'NO_CITY');
    if (await offers.hasOffer(orderId)) return queue.extend(orderId, now); // waiting on a driver
    const limitMs = (matcher.cities.get(job.cityId)?.searchTimeoutSec ?? 120) * 1000;
    if (now - job.startedAtMs >= limitMs) return offers.failNoDriver(job);
    const driverId = await matcher.match(job, now);
    if (driverId && (await offers.createOffer(job, driverId, now)))
      return queue.extend(orderId, now);
    return queue.park(orderId, now + retryMs);
  }
  return {
    processJob,
    async tick(now = Date.now(), onError = () => {}) {
      const ids = await queue.claim(instance, now, limit);
      await Promise.all(
        ids.map((id) =>
          processJob(id, now).catch(async (err) => {
            onError(err);
            await queue.park(id, now + retryMs);
          }),
        ),
      );
      return ids.length;
    },
  };
}
