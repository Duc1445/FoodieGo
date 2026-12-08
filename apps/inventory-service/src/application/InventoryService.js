import pool from '../config/database.js';

import { Reservation, ReservationStatus } from '../domain/Reservation.js';
import { InventoryRepository } from '../infrastructure/InventoryRepository.js';

const isBusinessViolation = (e) => e.code === 'BUSINESS';
const business = (reason) => Object.assign(new Error(reason), { code: 'BUSINESS' });

export class InventoryService {
  constructor(db = pool) {
    this.db = db;
    this.repo = new InventoryRepository(db);
  }

  _emit(client, eventType, orderId, payload, correlationId, traceId) {
    return this.repo.saveOutboxEvent(
      {
        eventType,
        eventVersion: 1,
        aggregateType: 'Order',
        aggregateId: orderId,
        payload: { orderId, ...payload, ...(traceId ? { traceId } : {}) },
        metadata: { traceId, correlationId },
      },
      client,
    );
  }

  /** Normalise [{sku, qty}] (v2) or [{menuItemId, quantity}] (legacy) and merge duplicate SKUs. */
  _normalise(items = []) {
    const merged = new Map();
    for (const i of items) {
      const sku = i.sku ?? i.menuItemId;
      const qty = i.qty ?? i.quantity;
      if (typeof sku !== 'string' || !Number.isInteger(qty) || qty <= 0)
        throw business('INVALID_ITEMS');
      merged.set(sku, (merged.get(sku) || 0) + qty);
    }
    if (merged.size === 0) throw business('INVALID_ITEMS');
    return [...merged].map(([sku, quantity]) => ({ sku, quantity }));
  }

  /**
   * ReserveInventoryCommand. All-or-nothing, idempotent per orderId: the first outcome is replayed
   * (RESERVED/CONFIRMED -> InventoryReserved again, anything else -> ReservationFailed).
   */
  async handleReserveCommand(payload, correlationId, traceId) {
    const { orderId } = payload;
    if (!orderId) throw new Error('ReserveInventoryCommand without orderId');
    const client = await this.db.connect();

    try {
      await client.query('BEGIN');

      const existing = await this.repo.findReservationByOrderId(orderId, client);
      if (existing) {
        if ([ReservationStatus.RESERVED, ReservationStatus.CONFIRMED].includes(existing.status)) {
          await this._emit(
            client,
            'InventoryReserved',
            orderId,
            { reservationId: existing.reservation_id, status: existing.status },
            correlationId,
            traceId,
          );
        } else {
          await this._emit(
            client,
            'ReservationFailed',
            orderId,
            {
              reservationId: existing.reservation_id,
              reason: existing.status === 'FAILED' ? 'RESERVATION_FAILED' : 'ALREADY_RELEASED',
            },
            correlationId,
            traceId,
          );
        }
        await client.query('COMMIT');
        return true;
      }

      const items = this._normalise(payload.items);
      const reservation = new Reservation({ orderId, items });
      // Must outlive the 30 minutes a restaurant has to accept (order-service saga-timeout.worker).
      reservation.markAsReserved(parseInt(process.env.RESERVATION_TTL || '2100', 10));

      for (const item of items) {
        const stock = await this.repo.getStockBySku(item.sku, client);
        if (!stock) throw business(`STOCK_NOT_FOUND:${item.sku}`);
        if (!stock.canReserve(item.quantity)) throw business(`INSUFFICIENT_STOCK:${item.sku}`);
        stock.reserve(item.quantity);
        await this.repo.updateStock(stock, client); // optimistic lock failure -> retry
      }

      await this.repo.createReservation(reservation, client);
      await this._emit(
        client,
        'InventoryReserved',
        orderId,
        {
          reservationId: reservation.reservationId,
          status: reservation.status,
          expiresAt: reservation.expiresAt,
        },
        correlationId,
        traceId,
      );

      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      if (!isBusinessViolation(error)) throw error;

      // Business failure: remember it and tell the order (ACK, no retry).
      const failClient = await this.db.connect();
      try {
        await failClient.query('BEGIN');
        const reservationId = await this.repo.createTombstone(orderId, 'FAILED', failClient);
        await this._emit(
          failClient,
          'ReservationFailed',
          orderId,
          { reservationId, reason: error.message },
          correlationId,
          traceId,
        );
        await failClient.query('COMMIT');
        return true;
      } catch (failErr) {
        await failClient.query('ROLLBACK');
        throw failErr;
      } finally {
        failClient.release();
      }
    } finally {
      client.release();
    }
  }

  /**
   * ConfirmInventoryCommand: the restaurant accepted, so the portions leave the stock for good.
   * Repeats, released orders and unknown orders are no-ops.
   */
  async handleConfirmCommand({ orderId }) {
    if (!orderId) throw new Error('ConfirmInventoryCommand without orderId');
    const client = await this.db.connect();

    try {
      await client.query('BEGIN');

      const reservation = await this.repo.findReservationByOrderId(orderId, client);
      const expired = reservation?.status === ReservationStatus.EXPIRED;
      if (expired || reservation?.status === ReservationStatus.RESERVED) {
        const reservationId = reservation.reservation_id;
        for (const row of await this.repo.getReservationItems(reservationId, client)) {
          const stock = await this.repo.getStockBySku(row.stock_item_id, client);
          // Late command: the portions are back in the stock, take them again. Throws (retry,
          // then dead-letter queue) when someone else bought them in the meantime.
          if (expired) stock.reserve(row.quantity);
          stock.confirmDeduction(row.quantity);
          await this.repo.updateStock(stock, client);
        }
        await this.repo.updateReservationStatus(reservationId, ReservationStatus.CONFIRMED, client);
      }

      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** ReleaseInventoryCommand: idempotent; always answers InventoryReleased. */
  async handleReleaseCommand(payload, correlationId, traceId) {
    const { orderId, reason } = payload;
    if (!orderId) throw new Error('ReleaseInventoryCommand without orderId');
    const client = await this.db.connect();

    try {
      await client.query('BEGIN');

      let reservation = await this.repo.findReservationByOrderId(orderId, client);
      let reservationId;
      if (!reservation) {
        // Release before reserve: leave a tombstone so a late Reserve is refused.
        reservationId = await this.repo.createTombstone(
          orderId,
          ReservationStatus.RELEASED,
          client,
        );
      } else {
        reservationId = reservation.reservation_id;
        const confirmed = reservation.status === ReservationStatus.CONFIRMED;
        if (confirmed || reservation.status === ReservationStatus.RESERVED) {
          for (const row of await this.repo.getReservationItems(reservationId, client)) {
            const stock = await this.repo.getStockBySku(row.stock_item_id, client);
            if (confirmed) stock.restock(row.quantity);
            else stock.release(row.quantity);
            await this.repo.updateStock(stock, client);
          }
          await this.repo.updateReservationStatus(
            reservationId,
            ReservationStatus.RELEASED,
            client,
          );
        }
      }

      await this._emit(
        client,
        'InventoryReleased',
        orderId,
        { reservationId, reason: reason || 'RELEASED' },
        correlationId,
        traceId,
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
