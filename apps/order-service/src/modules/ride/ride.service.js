import crypto from 'node:crypto';
import { loadRoadGraph, haversineM, quote } from '@foodiego/geo';
import { keys } from '@foodiego/realtime';
import { httpError } from '../../config/http-error.js';
import { getCities } from '../../config/cities.js';
import { logger } from '../../config/logger.js';

const QUOTE_TTL_SEC = 120;
const validPoint = (p) =>
  p &&
  typeof p.lat === 'number' &&
  typeof p.lng === 'number' &&
  Math.abs(p.lat) <= 90 &&
  Math.abs(p.lng) <= 180;

/** City of two points: both inside the same enabled city, else 400 CITY_NOT_SERVED. */
export function cityOf(cities, a, b) {
  const ca = cities.cityForPoint(a.lat, a.lng);
  const cb = cities.cityForPoint(b.lat, b.lng);
  if (!ca || ca !== cb) {
    throw httpError(400, 'CITY_NOT_SERVED', 'Both points must be inside the same served city');
  }
  return ca;
}

/** Road distance in metres; falls back to straight line x 1.3 when the graph has no route. */
export function roadRoute(cityId, from, to, graphFor = loadRoadGraph) {
  const r = graphFor(cityId).route([from.lat, from.lng], [to.lat, to.lng]);
  if (r) return r;
  logger.warn({ cityId, from, to }, 'no road route, using haversine x 1.3');
  const d = Math.round(haversineM([from.lat, from.lng], [to.lat, to.lng]) * 1.3);
  return {
    polyline: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    distanceM: d,
  };
}

export async function surgeOf(redis, cityId) {
  const v = Number(await redis.get(keys.surge(cityId)));
  return v >= 1 ? v : 1;
}

export class RideService {
  /** deps are injectable for tests: { redis, orderService, orderRepository, graphFor } */
  constructor({ redis, orderService, orderRepository, graphFor = loadRoadGraph }) {
    Object.assign(this, { redis, orderService, orderRepository, graphFor });
  }

  async quote(userId, { pickup, dropoff }) {
    if (!validPoint(pickup) || !validPoint(dropoff)) {
      throw httpError(400, 'INVALID_POINTS', 'pickup and dropoff need numeric lat/lng');
    }
    const cities = getCities();
    const cityId = cityOf(cities, pickup, dropoff);
    const { polyline, distanceM } = roadRoute(cityId, pickup, dropoff, this.graphFor);
    const surgeMultiplier = await surgeOf(this.redis, cityId);
    const { fareVnd } = quote({ city: cities.get(cityId), distanceM, surge: surgeMultiplier });
    const quoteId = crypto.randomUUID();
    const expiresAtMs = Date.now() + QUOTE_TTL_SEC * 1000;
    await this.redis.set(
      keys.quote(quoteId),
      JSON.stringify({ userId, cityId, pickup, dropoff, distanceM, fareVnd, surgeMultiplier }),
      'EX',
      QUOTE_TTL_SEC,
    );
    return { quoteId, cityId, distanceM, fareVnd, surgeMultiplier, expiresAtMs, polyline };
  }

  async createRide(userId, body) {
    if (String(body.paymentMethod || 'cash').toLowerCase() !== 'cash') {
      throw httpError(400, 'CASH_ONLY', 'Rides are paid in cash');
    }
    let q = null;
    if (body.quoteId) {
      const raw = await this.redis.get(keys.quote(body.quoteId));
      q = raw ? JSON.parse(raw) : null;
      // Single use, and only the owner's: a mismatch behaves exactly like an expired quote.
      if (!q || q.userId !== userId || (await this.redis.del(keys.quote(body.quoteId))) !== 1) {
        const fresh = await this.quote(userId, body);
        throw httpError(409, 'QUOTE_EXPIRED', 'The quote expired, please confirm the new price', {
          quote: fresh,
        });
      }
    } else {
      const fresh = await this.quote(userId, body);
      q = (({ cityId, distanceM, fareVnd, surgeMultiplier }) => ({
        cityId,
        distanceM,
        fareVnd,
        surgeMultiplier,
        pickup: body.pickup,
        dropoff: body.dropoff,
      }))(fresh);
    }

    const orderId = await this.orderService._inTx(null, async (tx) => {
      const id = await this.orderRepository.createRideOrder(tx, { userId, ...q });
      // Rides skip stock and restaurant: straight to the driver search.
      await this.orderService.changeOrderStatus(
        id,
        'SEARCHING_DRIVER',
        { role: 'system', actionType: 'RIDE_CREATED', reason: 'Ride requested' },
        null,
        tx,
      );
      return id;
    });
    return this.orderService.getOrderDetail(orderId, userId);
  }
}
