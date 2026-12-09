import { keys } from '@foodiego/realtime';
import { isPresent } from './matcher.js';
import { stuckKey } from './queue.js';

export const LOST_MS = 10_000;

/** All drivers known in a city's geo set, with their gf:drv hash. */
export async function listDrivers(redis, cityId, now = Date.now()) {
  const ids = await redis.zrange(keys.geo(cityId), 0, -1);
  if (!ids.length) return [];
  const p = redis.pipeline();
  ids.forEach((id) => p.hgetall(keys.drv(id)));
  const res = await p.exec();
  return ids.map((id, i) => {
    const d = res[i][1] || {};
    return {
      id,
      ...d,
      lat: Number(d.lat),
      lng: Number(d.lng),
      ts: Number(d.ts || 0),
      present: !!isPresent(d, now),
      sinceMs: now - Number(d.ts || 0),
    };
  });
}

/** Admin live view. Deliberately minimal: no customer data. */
export function createSnapshot({ redis, queue, cities }) {
  return async function snapshot(cityId, now = Date.now()) {
    const city = cityId || cities.enabled()[0]?.id || cities.list()[0]?.id;
    const [drivers, jobIds, surge, stuck, hb] = await Promise.all([
      listDrivers(redis, city, now),
      queue.idsForCity(city),
      redis.get(keys.surge(city)),
      redis.smembers(stuckKey(city)),
      Promise.all(['dispatch-1', 'dispatch-2'].map((i) => redis.exists(keys.dispatchHb(i)))),
    ]);
    const jobs = (await Promise.all(jobIds.map((id) => queue.getJob(id)))).filter(Boolean);
    return {
      cityId: city,
      drivers: drivers
        .filter((d) => d.status && d.status !== 'OFFLINE' && d.online !== '0')
        .map((d) => ({
          id: d.id,
          lat: d.lat,
          lng: d.lng,
          status: d.status,
          lost: d.status === 'BUSY' && d.sinceMs > LOST_MS,
        })),
      searching: jobs.map((j) => ({
        orderId: j.orderId,
        lat: j.pickupLat,
        lng: j.pickupLng,
        serviceType: j.serviceType,
      })),
      surge: surge ? Number(surge) : 1,
      dispatchers: { 'dispatch-1': hb[0] === 1, 'dispatch-2': hb[1] === 1 },
      stuck,
    };
  };
}
