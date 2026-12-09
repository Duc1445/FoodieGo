import pool from '../../../config/database.js';
import { ConflictError, InfrastructureError } from '@foodiego/core';
import crypto from 'crypto';
import { context, propagation } from '@opentelemetry/api';
import { EventFactory } from '@foodiego/contracts';
import { OrderEventPublisher } from '../publishers/order-event.publisher.js';
import { logger } from '../../../config/logger.js';

const publisher = new OrderEventPublisher();

export class CheckoutRepository {
  /**
   * Generates a request hash to check for payload changes on retry
   */
  _generateHash(userId, payload) {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify([userId, payload]))
      .digest('hex');
  }

  /** Order already created by this user with this idempotency key, or null. */
  async findCompletedCheckout(userId, payload) {
    const { rows } = await pool.query(
      `SELECT k.request_hash, o.id, o.status, o.total
       FROM idempotency_keys k JOIN orders o ON o.idempotency_key = k.key
       WHERE k.key = $1 AND k.status = 'COMPLETED' AND o.user_id = $2`,
      [payload.idempotencyKey, userId],
    );
    if (!rows[0]) return null;
    if (rows[0].request_hash !== this._generateHash(userId, payload)) {
      throw new ConflictError('Idempotency key already used with a different payload');
    }
    return { orderId: rows[0].id, status: rows[0].status, total: Number(rows[0].total) };
  }

  /**
   * Saves an order and outbox events in a single transaction with Idempotency
   */
  async createOrderWithOutbox(order, orderItems, outboxEvent, rawPayload, promotions = []) {
    const client = await pool.connect();
    try {
      const requestHash = this._generateHash(order.userId, rawPayload);

      await client.query('BEGIN');

      // 1. Idempotency Check (Locking the key)
      const idempotencyRes = await client.query(
        `
        INSERT INTO idempotency_keys (key, request_hash, status, expires_at)
        VALUES ($1, $2, 'IN_PROGRESS', NOW() + INTERVAL '24 HOURS')
        ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key 
        RETURNING request_hash, status, response;
      `,
        [order.idempotencyKey, requestHash],
      );

      const keyRecord = idempotencyRes.rows[0];

      if (keyRecord.status === 'COMPLETED') {
        if (keyRecord.request_hash !== requestHash) {
          throw new ConflictError('Idempotency key already used with a different payload');
        }
        await client.query('ROLLBACK');
        return keyRecord.response.orderId;
      }

      if (keyRecord.status === 'IN_PROGRESS' && idempotencyRes.command !== 'INSERT') {
        // Another request is currently processing this
        await client.query('ROLLBACK');
        throw new Error('Request is currently processing');
      }

      // 2. Insert Order
      const insertOrderQuery = `
        INSERT INTO orders (
          user_id, restaurant_id, status, subtotal, delivery_fee, tax, discount, total, currency, payment_method, address_id, idempotency_key,
          city_id, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, distance_m, surge_multiplier
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        RETURNING id;
      `;
      const orderRes = await client.query(insertOrderQuery, [
        order.userId,
        order.restaurantId,
        order.status,
        order.subtotal,
        order.deliveryFee,
        order.tax,
        order.discount,
        order.total,
        order.currency || 'VND',
        order.paymentMethod,
        order.addressId,
        order.idempotencyKey,
        order.cityId ?? null,
        order.pickup?.lat ?? null,
        order.pickup?.lng ?? null,
        order.dropoff?.lat ?? null,
        order.dropoff?.lng ?? null,
        order.distanceM ?? null,
        order.surgeMultiplier ?? 1,
      ]);
      const orderId = orderRes.rows[0].id;

      // 3. Insert Order Items (Immutable Snapshots)
      if (orderItems && orderItems.length > 0) {
        for (const item of orderItems) {
          await client.query(
            `
            INSERT INTO order_items (
              order_id, menu_item_id, quantity, item_name, item_price, price_version
            ) VALUES ($1, $2, $3, $4, $5, $6)
          `,
            [
              orderId,
              item.menuItemId,
              item.quantity,
              item.itemName,
              item.itemPrice,
              item.priceVersion,
            ],
          );
        }
      }

      // 4. Insert Promotion Usages if any
      for (const vp of promotions) {
        await client.query(
          `
          INSERT INTO promotion_usages (promotion_id, user_id, order_id, discount_value)
          VALUES ($1, $2, $3, $4)
          `,
          [vp.promotion.id, order.userId, orderId, vp.discountAmount],
        );

        await client.query(
          `UPDATE promotions SET usage_count = usage_count + 1, updated_at = NOW() WHERE id = $1`,
          [vp.promotion.id],
        );
      }

      // 5. Insert Outbox Event with Full Metadata
      if (outboxEvent) {
        // Build standardize event via Factory
        const event = EventFactory.create(
          outboxEvent.eventType,
          'Order', // aggregateType
          orderId, // aggregateId
          { orderId, ...outboxEvent.payload },
          outboxEvent.correlationId || orderId,
          outboxEvent.payload.traceId, // traceId
        );

        // This executes: Validation -> Logging -> Serialization -> DB Tx Insert
        await publisher.publish(event, client, logger);
      }

      // 5. Update Idempotency Key
      await client.query(
        `
        UPDATE idempotency_keys 
        SET status = 'COMPLETED', response = $1
        WHERE key = $2
      `,
        [JSON.stringify({ orderId }), order.idempotencyKey],
      );

      await client.query('COMMIT');
      return orderId;
    } catch (err) {
      await client.query('ROLLBACK');

      // Update Idempotency Key on Failure if it was locked by this transaction
      if (
        err.message !== 'Request is currently processing' &&
        err.message !== 'Idempotency key already used with a different payload'
      ) {
        // Optionally log the failure, but we let the caller handle it.
        // A failed request could technically allow the key to be retried by updating to FAILED.
        try {
          const client2 = await pool.connect();
          await client2.query(`UPDATE idempotency_keys SET status = 'FAILED' WHERE key = $1`, [
            order.idempotencyKey,
          ]);
          client2.release();
        } catch (e) {
          /* ignore cleanup error */
        }
      }

      throw new InfrastructureError(`Database transaction failed during checkout: ${err.message}`);
    } finally {
      client.release();
    }
  }

  /** Coordinates of one of the user's addresses (columns added by migration 020). */
  async getAddress(userId, addressId) {
    const { rows } = await pool.query(
      `SELECT latitude, longitude, city_id FROM addresses
       WHERE id = $1 AND user_id = $2 AND is_active = true`,
      [addressId, userId],
    );
    return rows[0] || null;
  }

  async getOrderById(orderId) {
    const client = await pool.connect();
    try {
      const res = await client.query('SELECT * FROM orders WHERE id = $1', [orderId]);
      return res.rows[0];
    } finally {
      client.release();
    }
  }

  async updateOrderStatus(
    orderId,
    status,
    previousStatus = null,
    actorId = null,
    actorRole = null,
    actionType = null,
    outboxEvent = null,
    trx = null,
    note = null,
  ) {
    const client = trx || (await pool.connect());
    try {
      if (!trx) await client.query('BEGIN');
      await client.query(`UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2`, [
        status,
        orderId,
      ]);

      if (previousStatus && previousStatus !== status) {
        await client.query(
          `
          INSERT INTO order_status_history (
            order_id, previous_status, new_status, actor_id, actor_role, action_type, note
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        `,
          [orderId, previousStatus, status, actorId, actorRole, actionType, note],
        );
      }

      if (outboxEvent) {
        // Build standardize event via Factory
        const event = EventFactory.create(
          outboxEvent.eventType,
          'Order', // aggregateType
          orderId, // aggregateId
          outboxEvent.payload,
          outboxEvent.correlationId || orderId,
          outboxEvent.traceId,
        );

        // This executes: Validation -> Logging -> Serialization -> DB Tx Insert
        await publisher.publish(event, client, logger);
      }

      if (!trx) await client.query('COMMIT');
    } catch (err) {
      if (!trx) await client.query('ROLLBACK');
      throw new InfrastructureError(`Failed to update order status: ${err.message}`);
    } finally {
      if (!trx) client.release();
    }
  }
}
