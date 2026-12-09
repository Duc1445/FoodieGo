import { channels, publish } from '@foodiego/realtime';
import { logger } from './logger.js';
import { incRealtimeFailure } from './metrics.js';

let injected = null;
/** Tests inject a fake redis; without it, NODE_ENV=test publishes nothing. */
export const setRealtimeRedis = (r) => {
  injected = r;
};

async function redis() {
  if (injected) return injected;
  if (process.env.NODE_ENV === 'test') return null;
  return (await import('./redis.js')).default;
}

/** Best effort: runs after commit, a failure is logged and counted, never thrown. */
export async function publishOrderStatus(msg, driverIds = []) {
  try {
    const r = await redis();
    if (!r) return;
    const body = { type: 'OrderStatusChanged', ...msg };
    const targets = [channels.order(msg.orderId), ...driverIds.map((d) => channels.driver(d))];
    if (msg.cityId) targets.push(channels.city(msg.cityId));
    await Promise.all(targets.map((c) => publish(r, c, body)));
  } catch (err) {
    incRealtimeFailure();
    logger.warn({ err: err.message, orderId: msg.orderId }, 'realtime publish failed');
  }
}
