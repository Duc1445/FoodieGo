import { keys } from '@foodiego/realtime';
import { EventRegistry } from '@foodiego/rabbit';
import { jobFromOrder, stuckKey } from './queue.js';

export const INTAKE_QUEUE = 'foodiego.queue.DispatchIntake'; // shared by dispatch-1/2: competing consumers
const TERMINAL = ['DELIVERED', 'CANCELLED', 'FAILED'];

export function createIntake({ redis, queue, offers, order, log = console }) {
  async function enqueueFromOrder(orderId, now = Date.now()) {
    if (await queue.exists(orderId)) return false;
    const o = await order.getOrder(orderId);
    if (o.status && o.status !== 'SEARCHING_DRIVER') return false; // stale event
    return (await queue.enqueue(orderId, jobFromOrder({ ...o, orderId }, now), now)) === 1;
  }

  /** payload of OrderStatusChanged */
  async function onOrderEvent(p, now = Date.now()) {
    const { orderId, toState } = p;
    if (!orderId) return;
    if (toState === 'SEARCHING_DRIVER') return enqueueFromOrder(orderId, now);
    if (toState === 'PICKED_UP') {
      if (p.driverId && (await redis.hget(keys.drv(p.driverId), 'orderId')) === orderId)
        await redis.hset(keys.drv(p.driverId), { phase: 'PICKED_UP', phaseAtMs: now });
      return;
    }
    if (toState === 'ASSIGNED' || TERMINAL.includes(toState)) {
      await queue.remove(orderId);
      await offers.revokeOffer(orderId, 'ORDER_CLOSED', now);
    }
    if (TERMINAL.includes(toState)) {
      let driverId = p.driverId;
      if (!driverId) driverId = (await order.getOrder(orderId).catch(() => null))?.driverId;
      if (driverId) await offers.freeDriver(driverId, orderId);
      if (p.cityId) await redis.srem(stuckKey(p.cityId), orderId);
    }
  }

  /** Startup reconcile: orders that were SEARCHING while we (or both dispatchers) were down. */
  async function reconcile(now = Date.now()) {
    const rows = await order.listSearching();
    for (const r of rows) await queue.enqueue(r.orderId, jobFromOrder(r, now), now);
    return rows.length;
  }

  /** Raw channel consume on ONE shared queue. Bypasses the Postgres inbox: ZADD/HSET are idempotent. */
  async function start(adapter) {
    await adapter.connect();
    const ch = adapter.channel;
    const type = 'OrderStatusChanged';
    const exchange = EventRegistry.getTopicFor(type);
    await adapter._ensureExchange(exchange);
    await ch.assertQueue(INTAKE_QUEUE, { durable: true });
    await ch.bindQueue(INTAKE_QUEUE, exchange, type);
    await ch.consume(INTAKE_QUEUE, async (msg) => {
      if (!msg) return;
      let env;
      try {
        env = JSON.parse(msg.content.toString());
      } catch {
        return ch.ack(msg);
      }
      try {
        await onOrderEvent(env.payload || {});
        ch.ack(msg);
      } catch (err) {
        log.error('[intake] failed, requeue in 2s:', err.message);
        setTimeout(() => ch.nack(msg, false, true), 2000);
      }
    });
  }

  return { onOrderEvent, reconcile, start, enqueueFromOrder };
}
