import pool from '../config/database.js';
import { logger } from '../config/logger.js';
import { OrderService } from '../modules/order/services/order.service.js';

const orderService = new OrderService();

/**
 * Saga Timeout Worker: CREATED orders older than 30 minutes (saga stalled) become FAILED
 * (SYSTEM), then reconcile() emits the compensations (release inventory / refund).
 */
export async function runTimeoutSweep() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(`
      SELECT id FROM orders
      WHERE status = 'CREATED' AND created_at < NOW() - INTERVAL '30 MINUTES'
      FOR UPDATE SKIP LOCKED
    `);

    for (const { id: orderId } of rows) {
      const reason = 'SYSTEM_TIMEOUT';
      await orderService.changeOrderStatus(
        orderId,
        'FAILED',
        { role: 'system', actionType: 'SAGA_TIMEOUT', reason },
        null,
        client,
      );
      await orderService._emit(client, 'OrderFailed', { orderId, reason });
      logger.info({ orderId, reason }, 'Order timed out and compensations emitted');
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('Failed to run Saga Timeout Sweep:', err);
  } finally {
    client.release();
  }
}
