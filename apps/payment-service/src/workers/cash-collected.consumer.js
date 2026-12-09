import { EventConsumer } from '@foodiego/rabbit';
import pool from '../config/database.js';

/**
 * CashCollected (order-service, on DELIVERED of a cash order): the driver took the money at the
 * door, so record a CAPTURED cash payment. Idempotent on orderId via the idempotency key.
 */
export class CashCollectedConsumer extends EventConsumer {
  getEventType() {
    return 'CashCollected';
  }

  async handle(event, trx) {
    const { orderId, amount, currency = 'VND' } = event.payload;
    const db = trx || pool;
    await db.query(
      `INSERT INTO payments (order_id, amount, currency, status, payment_method, gateway_provider, idempotency_key)
       VALUES ($1, $2, $3, 'CAPTURED', 'cash', 'cash', $4)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [orderId, amount, currency, `cash:${orderId}`],
    );
  }
}
