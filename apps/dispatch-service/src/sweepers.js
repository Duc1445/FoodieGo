import { keys, channels, publish } from '@foodiego/realtime';
import { listDrivers, LOST_MS } from './snapshot.js';
import { stuckKey } from './queue.js';

export const GIVE_UP_LOST_MS = 120_000; // ASSIGNED driver silent this long -> requeue (PICKED_UP: keep trip, alert)
export const ASSIGNED_MAX_MS = 15 * 60_000;
export const PICKED_UP_STUCK_MS = 60 * 60_000;

export function createSweepers({
  redis,
  cities,
  offers,
  order,
  metrics,
  pub = publish,
  log = console,
}) {
  const once = async (key, ttlMs) => (await redis.set(key, '1', 'PX', ttlMs, 'NX')) === 'OK';

  async function sweepDrivers(now = Date.now()) {
    for (const city of cities.enabled()) {
      for (const d of await listDrivers(redis, city.id, now)) {
        if (d.status !== 'BUSY' || !d.orderId) continue;
        const lostKey = `gf:dispatch:lost:${d.id}`;
        if (d.sinceMs <= LOST_MS) {
          await redis.del(lostKey, `${lostKey}:order`);
          continue;
        }
        const msg = {
          type: 'DriverConnectionLost',
          driverId: d.id,
          orderId: d.orderId,
          cityId: city.id,
          sinceMs: d.sinceMs,
        };
        if (await once(lostKey, 600_000)) await pub(redis, channels.city(city.id), msg);
        const phase = d.phase || 'ASSIGNED';
        if (phase === 'PICKED_UP') {
          // trip is kept; after 120 s also tell the customer
          if (d.sinceMs > GIVE_UP_LOST_MS && (await once(`${lostKey}:order`, 600_000)))
            await pub(redis, channels.order(d.orderId), msg);
          continue;
        }
        if (d.sinceMs <= GIVE_UP_LOST_MS || !(await once(`gf:dispatch:sweep:${d.orderId}`, 10_000)))
          continue;
        await offers.requeueAssigned(d.orderId, d.id, 'DRIVER_LOST', now);
      }
    }
  }

  // ASSIGNED for 15 min even while pinging (separate pass so a live-but-idle driver is also released)
  async function sweepAssignedTimeout(now = Date.now()) {
    for (const city of cities.enabled()) {
      for (const d of await listDrivers(redis, city.id, now)) {
        if (d.status !== 'BUSY' || !d.orderId || (d.phase || 'ASSIGNED') !== 'ASSIGNED') continue;
        if (now - Number(d.phaseAtMs || now) <= ASSIGNED_MAX_MS) continue;
        if (!(await once(`gf:dispatch:sweep:${d.orderId}`, 10_000))) continue;
        await offers.requeueAssigned(d.orderId, d.id, 'ASSIGNED_TIMEOUT', now);
      }
    }
  }

  async function sweepStuck(now = Date.now()) {
    for (const city of cities.enabled()) {
      for (const d of await listDrivers(redis, city.id, now)) {
        if (
          d.status !== 'BUSY' ||
          d.phase !== 'PICKED_UP' ||
          now - Number(d.phaseAtMs || now) <= PICKED_UP_STUCK_MS
        )
          continue;
        if ((await redis.sadd(stuckKey(city.id), d.orderId)) !== 1) continue;
        try {
          await order.flagStuck(d.orderId);
        } catch (err) {
          await redis.srem(stuckKey(city.id), d.orderId); // retry next sweep
          throw err;
        }
        await pub(redis, channels.city(city.id), {
          type: 'OrderStuck',
          orderId: d.orderId,
          cityId: city.id,
        });
      }
    }
  }

  return {
    sweepDrivers: async (now) => {
      await sweepDrivers(now);
      await sweepAssignedTimeout(now);
    },
    sweepStuck,
  };
}
