import { keys, channels, publish } from '@foodiego/realtime';
import { SCRIPTS, offerExpKey, jobFromOrder } from './queue.js';

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createOffers({
  redis,
  queue,
  order,
  cities,
  metrics,
  pub = publish,
  log = console,
}) {
  const take = (mode, orderId, driverId, now) =>
    redis.eval(
      SCRIPTS.take,
      2,
      keys.offer(orderId),
      offerExpKey,
      mode,
      orderId,
      driverId ?? '',
      now,
    );
  const nextToken = () => redis.incr(keys.fencing);
  const unlockDriver = (driverId, orderId) =>
    redis.eval(SCRIPTS.unlock, 1, keys.lockDrv(driverId), orderId);
  const freeDriver = (driverId, orderId) =>
    redis.eval(SCRIPTS.free, 1, keys.drv(driverId), orderId);
  const revoked = (driverId, orderId, reason) =>
    pub(redis, channels.driver(driverId), { type: 'OfferRevoked', orderId, reason });

  /** Offer lost (declined/expired): remember the driver, free them, retry the order immediately. */
  async function offerLost(orderId, driverId, reason, now) {
    await queue.declineFor(orderId, driverId);
    await unlockDriver(driverId, orderId);
    await queue.park(orderId, now);
    if (reason === 'EXPIRED') await revoked(driverId, orderId, reason);
  }

  const o = {
    unlockDriver,
    freeDriver,
    hasOffer: async (orderId) => (await redis.exists(keys.offer(orderId))) === 1,

    /** false when the order already has an offer (driver lock is released again) */
    async createOffer(job, driverId, now = Date.now()) {
      const token = await nextToken();
      const ms = (cities.get(job.cityId)?.offerTimeoutSec ?? 15) * 1000;
      const expiresAtMs = now + ms;
      const ok = await redis.eval(
        SCRIPTS.offer,
        3,
        keys.offer(job.orderId),
        keys.offerDrv(driverId),
        offerExpKey,
        job.orderId,
        driverId,
        expiresAtMs,
        token,
      );
      if (!ok) {
        await unlockDriver(driverId, job.orderId);
        return false;
      }
      await redis.set(keys.lockOrder(job.orderId), token, 'PX', 20000);
      await pub(redis, channels.driver(driverId), {
        type: 'DispatchOffer',
        ...offerView(job, expiresAtMs),
      });
      metrics.inc('offers_total', { result: 'sent' });
      return true;
    },

    async currentOffer(driverId, now = Date.now()) {
      const orderId = await redis.get(keys.offerDrv(driverId));
      if (!orderId) return null;
      const off = await redis.hgetall(keys.offer(orderId));
      if (!off.driverId || off.driverId !== driverId || Number(off.expiresAtMs) <= now) return null;
      const job = await queue.getJob(orderId);
      return job ? offerView(job, Number(off.expiresAtMs)) : null;
    },

    async accept(orderId, driverId, now = Date.now()) {
      const [code, , token] = await take('accept', orderId, driverId, now);
      if (code === 403) throw new HttpError(403, 'NOT_YOUR_OFFER');
      if (code === 404) throw new HttpError(404, 'OFFER_NOT_FOUND');
      if (code === 410) throw new HttpError(410, 'OFFER_EXPIRED');
      // We own the offer exclusively now. Bind the driver BEFORE releasing the lock so the matcher
      // (which re-checks status under the lock) can never hand them a second order.
      await redis.hset(keys.drv(driverId), {
        status: 'BUSY',
        orderId,
        phase: 'ASSIGNED',
        phaseAtMs: now,
      });
      await unlockDriver(driverId, orderId);
      try {
        await order.assign(orderId, { driverId, fencingToken: Number(token) });
      } catch (err) {
        await freeDriver(driverId, orderId);
        if (err.status === 409) {
          await revoked(driverId, orderId, 'CONFLICT');
          await queue.remove(orderId); // order moved on (cancelled / assigned elsewhere)
          throw new HttpError(409, err.code || 'ORDER_CONFLICT');
        }
        await queue.park(orderId, now); // transient failure: let the order be offered again
        throw new HttpError(502, 'ORDER_SERVICE_UNAVAILABLE');
      }
      await queue.remove(orderId);
      metrics.inc('offers_total', { result: 'accepted' });
      return { orderId, status: 'ASSIGNED' };
    },

    async decline(orderId, driverId, now = Date.now()) {
      const [code] = await take('decline', orderId, driverId, now);
      if (code === 403) throw new HttpError(403, 'NOT_YOUR_OFFER');
      if (code !== 1) throw new HttpError(404, 'OFFER_NOT_FOUND');
      metrics.inc('offers_total', { result: 'declined' });
      await offerLost(orderId, driverId, 'DECLINED', now);
      return { orderId, status: 'DECLINED' };
    },

    /** returns number of offers expired by THIS call */
    async expireOffers(now = Date.now()) {
      const ids = await redis.zrangebyscore(offerExpKey, '-inf', now, 'LIMIT', 0, 50);
      let n = 0;
      for (const orderId of ids) {
        const [code, driverId] = await take('expire', orderId, '', now);
        if (code !== 1) continue;
        n++;
        metrics.inc('offers_total', { result: 'expired' });
        await offerLost(orderId, driverId, 'EXPIRED', now);
      }
      return n;
    },

    /** order cancelled / assigned / done: drop any live offer and tell the driver */
    async revokeOffer(orderId, reason = 'ORDER_CLOSED', now = Date.now()) {
      const [code, driverId] = await take('revoke', orderId, '', now);
      if (code !== 1) return false;
      await unlockDriver(driverId, orderId);
      await revoked(driverId, orderId, reason);
      return true;
    },

    /** 120 s without a driver */
    async failNoDriver(job, reason = 'NO_DRIVER') {
      const fencingToken = await nextToken();
      try {
        await order.fail(job.orderId, { reason, fencingToken });
      } catch (err) {
        if (err.status !== 409) throw err; // 409: already moved on, drop the job anyway
      }
      await queue.remove(job.orderId);
    },

    /** ASSIGNED order goes back to SEARCHING_DRIVER (driver release / lost signal / 15 min) */
    async requeueAssigned(orderId, driverId, reason, now = Date.now()) {
      const fencingToken = await nextToken();
      try {
        await order.requeue(orderId, { reason, fencingToken });
      } catch (err) {
        if (err.status === 409) {
          await freeDriver(driverId, orderId);
          return false;
        }
        throw err;
      }
      await freeDriver(driverId, orderId);
      const fresh = await order.getOrder(orderId);
      const job = jobFromOrder({ ...fresh, orderId }, now);
      job.declined = [driverId];
      await queue.enqueue(orderId, job, now);
      return true;
    },

    async release(orderId, driverId, now = Date.now()) {
      const d = await redis.hgetall(keys.drv(driverId));
      if (d.orderId !== orderId) throw new HttpError(403, 'NOT_YOUR_ORDER');
      if (d.phase && d.phase !== 'ASSIGNED') throw new HttpError(409, 'NOT_RELEASABLE');
      if (!(await o.requeueAssigned(orderId, driverId, 'DRIVER_RELEASED', now)))
        throw new HttpError(409, 'INVALID_TRANSITION');
      return { orderId, status: 'SEARCHING_DRIVER' };
    },
  };
  return o;
}

export function offerView(job, expiresAtMs) {
  return {
    orderId: job.orderId,
    serviceType: job.serviceType,
    cityId: job.cityId,
    pickup: { lat: job.pickupLat, lng: job.pickupLng },
    dropoff: { lat: job.dropoffLat, lng: job.dropoffLng },
    distanceM: job.distanceM,
    fareVnd: job.fareVnd,
    cashToCollectVnd: job.cashVnd,
    ...(job.restaurantName ? { restaurantName: job.restaurantName } : {}),
    expiresAtMs,
  };
}
