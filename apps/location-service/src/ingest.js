import { keys, channels, publish } from '@foodiego/realtime';
import { haversineM } from '@foodiego/geo';
import { maybeTrail } from './trail.js';

export const MAX_SPEED_KMH = 120;
export const MAX_BATCH = 200;

// Returns 'accepted' | 'dropped'. driverId always comes from the JWT.
export async function ingestPoint({ redis, pg, cities, now }, driverId, p) {
  const lat = Number(p?.lat),
    lng = Number(p?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'dropped';
  const t = now();
  const rec = p.recordedAtMs === undefined ? t : Number(p.recordedAtMs);
  if (!Number.isFinite(rec) || rec > t + 60000) return 'dropped';
  const cityId = cities.cityForPoint(lat, lng); // only enabled cities
  if (!cityId) return 'dropped';

  const h = await redis.hgetall(keys.drv(driverId));
  const curTs = Number(h.ts) || 0;
  const orderId = h.orderId || null;
  const heading = Number.isFinite(Number(p.heading)) ? Number(p.heading) : undefined;

  if (curTs && rec <= curTs) {
    // stale/duplicate: trail only, never moves the position
    const ok = await maybeTrail(
      { redis, pg, keys },
      { driverId, orderId, cityId, lat, lng, recordedAt: rec },
    ).catch(() => false);
    return ok ? 'accepted' : 'dropped';
  }
  if (curTs && h.lat !== undefined) {
    const dt = Math.max((rec - curTs) / 1000, 0.001);
    const kmh = (haversineM([Number(h.lat), Number(h.lng)], [lat, lng]) / dt) * 3.6;
    if (kmh > MAX_SPEED_KMH) return 'dropped';
  }

  if (h.cityId && h.cityId !== cityId) await redis.zrem(keys.geo(h.cityId), driverId);
  await redis.geoadd(keys.geo(cityId), lng, lat, driverId);
  await redis.hset(keys.drv(driverId), { lat, lng, cityId, ts: rec });
  const status = h.status || 'OFFLINE';
  const msgs = [
    publish(redis, channels.city(cityId), {
      type: 'LocationUpdated',
      driverId,
      cityId,
      lat,
      lng,
      status,
      heading,
    }),
  ];
  if (orderId)
    msgs.push(
      publish(redis, channels.order(orderId), {
        type: 'DriverLocation',
        orderId,
        driverId,
        lat,
        lng,
        heading,
      }),
    );
  await Promise.all(msgs);
  await maybeTrail(
    { redis, pg, keys },
    { driverId, orderId, cityId, lat, lng, recordedAt: rec },
  ).catch(() => {});
  return 'accepted';
}
