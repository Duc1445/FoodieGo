export const TRAIL_EVERY_MS = 15000;

// Samples at most one point per 15 s per driver; only while the driver is on a trip.
export async function maybeTrail(
  { redis, pg, keys },
  { driverId, orderId, cityId, lat, lng, recordedAt },
) {
  if (!orderId) return false;
  const k = keys.trailLast(driverId);
  const last = Number(await redis.get(k)) || 0;
  if (last && Math.abs(recordedAt - last) < TRAIL_EVERY_MS) return false;
  await redis.set(k, String(recordedAt), 'EX', 3600);
  await pg.query(
    'INSERT INTO driver_trail (driver_id, order_id, city_id, lat, lng, recorded_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [driverId, orderId, cityId, lat, lng, new Date(recordedAt)],
  );
  return true;
}

export const purgeOldTrail = (pg) =>
  pg.query("DELETE FROM driver_trail WHERE recorded_at < now() - interval '30 days'");
