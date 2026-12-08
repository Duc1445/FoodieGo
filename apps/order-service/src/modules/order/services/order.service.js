import { OrderRepository } from '../repositories/order.repository.js';
import { NotFoundError, AuthorizationError, ConflictError, ValidationError } from '@foodiego/core';
import { EventFactory, eventValidator } from '@foodiego/contracts';
import { OrderStateMachine, OrderStatus } from '../../checkout/state/order.state.js';
import * as deliveryRepository from '../../delivery/repositories/delivery.repository.js';
import { CheckoutRepository } from '../../checkout/repositories/checkout.repository.js';
import pool from '../../../config/database.js';
import { context as otelContext, propagation } from '@opentelemetry/api';

const orderRepository = new OrderRepository();
const checkoutRepo = new CheckoutRepository();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DEAD = new Set([OrderStatus.CANCELLED, OrderStatus.FAILED]);
const ACTOR_ROLES = new Set(['system', 'merchant', 'admin', 'driver', 'customer']);

function extractTraceMetadata(event) {
  return {
    traceId: event.payload?.traceId || event.metadata?.traceId || event.traceId,
    causationId: event.eventId,
  };
}

const orderIdOf = (event) => event.payload?.orderId || event.aggregateId;

export class OrderService {
  async getUserOrders(userId) {
    return await orderRepository.findOrdersByUserId(userId);
  }

  async getMerchantOrders(restaurantId) {
    return await orderRepository.findOrdersByRestaurantId(restaurantId);
  }

  async getMerchantStats(restaurantId) {
    return await orderRepository.getMerchantStats(restaurantId);
  }

  async getOrderDetail(orderId, userId) {
    const order = await orderRepository.findOrderDetailById(orderId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    // Customer data isolation (skip if userId is null, for internal access)
    if (userId !== null && order.userId !== userId) {
      throw new AuthorizationError('Access denied to this order');
    }

    return order;
  }

  /** Minimal lookup for chat-review-service (no PII beyond ids). */
  async getInternalOrder(orderId) {
    const o = await orderRepository.findOrderDetailById(orderId);
    if (!o) return null;
    return {
      orderId: o.id,
      status: o.status,
      customerId: o.customerId,
      driverId: o.driverId,
      restaurantId: o.restaurantId,
      merchantAcceptedAt: o.merchantAcceptedAt ?? null,
      merchantUserIds: o.merchantUserIds,
    };
  }

  /** Runs fn inside the caller's transaction, or opens (and commits) its own. */
  async _inTx(trx, fn) {
    if (trx) return fn(trx);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async changeOrderStatus(orderId, newStatus, context = {}, outboxEvent = null, trx = null) {
    const { role = 'system', actorId = null, actionType = null, reason = null } = context;

    if (!ACTOR_ROLES.has(role)) {
      throw new AuthorizationError('Unknown actor role');
    }

    return this._inTx(trx, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) {
        throw new NotFoundError('Order not found');
      }

      const machine = new OrderStateMachine(order.status);
      const verdict = machine.verdict(newStatus, role);
      if (!verdict.allowed) {
        if (verdict.code === 'FORBIDDEN_ROLE') throw new AuthorizationError(verdict.message);
        throw new ConflictError(verdict.message);
      }

      await checkoutRepo.updateOrderStatus(
        orderId,
        newStatus,
        order.status,
        actorId,
        role,
        actionType,
        outboxEvent,
        tx,
        reason && String(reason),
      );

      await this._emit(tx, 'OrderStatusChanged', {
        orderId,
        fromState: order.status,
        toState: newStatus,
        actorRole: role.toUpperCase(),
        ...(reason ? { reason: String(reason) } : {}),
      });

      // Accepted means sold: the reservation must no longer expire back into the stock.
      if (newStatus === OrderStatus.SEARCHING_DRIVER && order.inventory_status === 'RESERVED') {
        await this._emit(tx, 'ConfirmInventoryCommand', { orderId });
      }

      // Dispatch on SEARCHING_DRIVER, compensations on CANCELLED/FAILED.
      await this.reconcile(tx, orderId, { causationId: actorId });

      return { id: orderId, status: newStatus };
    });
  }

  /** Customer cancellation. Idempotent: a repeat re-runs compensations only. */
  async cancelOrder(orderId, userId) {
    return this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      const owner = await tx.query('SELECT user_id FROM orders WHERE id = $1', [orderId]);
      if (owner.rows[0]?.user_id !== userId) {
        throw new AuthorizationError('Access denied to this order');
      }

      if (order.status !== OrderStatus.CANCELLED) {
        // Customer rule: only while CREATED and before the restaurant accepted.
        if (order.merchant_accepted_at) {
          throw Object.assign(new ConflictError('The restaurant already accepted this order'), {
            code: 'MERCHANT_ALREADY_ACCEPTED',
          });
        }
        if (order.status !== OrderStatus.CREATED) {
          throw Object.assign(
            new ConflictError(`Order can no longer be cancelled in state ${order.status}`),
            {
              code: 'INVALID_TRANSITION',
            },
          );
        }
        await this.changeOrderStatus(
          orderId,
          OrderStatus.CANCELLED,
          {
            role: 'customer',
            actorId: userId,
            actionType: 'CUSTOMER_CANCEL',
            reason: 'CANCELLED_BY_CUSTOMER',
          },
          null,
          tx,
        );
        await this._emit(tx, 'OrderCancelled', { orderId, reason: 'CANCELLED_BY_CUSTOMER' });
      } else {
        await this.reconcile(tx, orderId); // retry of a cancel: just re-run compensations
      }
      return { id: orderId, status: OrderStatus.CANCELLED };
    });
  }

  /**
   * Restaurant accepts a paid, stocked order: records the fact, CREATED -> SEARCHING_DRIVER
   * (dispatch via reconcile). Idempotent: a repeat on an already accepted order is a no-op.
   */
  async merchantAccept(orderId, actor = {}) {
    const { role = 'merchant', actorId = null } = actor;
    return this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (order.merchant_accepted_at && !DEAD.has(order.status)) {
        return { id: orderId, status: order.status, merchantAccepted: true };
      }
      if (order.status !== OrderStatus.CREATED) {
        throw Object.assign(
          new ConflictError(`Order cannot be accepted in state ${order.status}`),
          {
            code: 'INVALID_TRANSITION',
          },
        );
      }
      const cod = ['cod', 'cash'].includes(String(order.payment_method || '').toLowerCase());
      if (
        (order.payment_status !== 'AUTHORIZED' && !cod) ||
        order.inventory_status !== 'RESERVED'
      ) {
        throw Object.assign(new ConflictError('Order is not paid and reserved yet'), {
          code: 'ORDER_NOT_READY',
        });
      }
      await orderRepository.markMerchantAccepted(tx, orderId);
      await this.changeOrderStatus(
        orderId,
        OrderStatus.SEARCHING_DRIVER,
        { role, actorId, actionType: 'MERCHANT_ACCEPT', reason: 'Accepted by restaurant' },
        null,
        tx,
      );
      return { id: orderId, status: OrderStatus.SEARCHING_DRIVER, merchantAccepted: true };
    });
  }

  /** Restaurant rejects before accepting: CREATED -> CANCELLED + refund/release via reconcile. */
  async merchantReject(orderId, reason, actor = {}) {
    const { role = 'merchant', actorId = null } = actor;
    return this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (order.status === OrderStatus.CANCELLED) {
        await this.reconcile(tx, orderId);
        return { id: orderId, status: OrderStatus.CANCELLED };
      }
      if (order.status !== OrderStatus.CREATED || order.merchant_accepted_at) {
        throw Object.assign(
          new ConflictError(`Order cannot be rejected in state ${order.status}`),
          {
            code: order.merchant_accepted_at ? 'MERCHANT_ALREADY_ACCEPTED' : 'INVALID_TRANSITION',
          },
        );
      }
      const why = reason || 'REJECTED_BY_RESTAURANT';
      await this.changeOrderStatus(
        orderId,
        OrderStatus.CANCELLED,
        { role, actorId, actionType: 'MERCHANT_REJECT', reason: why },
        null,
        tx,
      );
      await this._emit(tx, 'OrderCancelled', { orderId, reason: String(why) });
      return { id: orderId, status: OrderStatus.CANCELLED };
    });
  }

  // --- SAGA CONSUMERS ---

  async _lock(trx, event) {
    const orderId = orderIdOf(event);
    const order = await orderRepository.findByIdForUpdate(trx, orderId);
    if (!order) throw new NotFoundError('Order not found');
    return { orderId, order };
  }

  /** Record a fact (payment/inventory status) whatever state the order is in. */
  async _learn(trx, order, column, from, to) {
    if (order[column] !== from) return;
    await orderRepository.setFact(trx, order.id, column, to);
    order[column] = to;
  }

  /**
   * Derives compensations/dispatch purely from the CURRENT order row.
   * Safe to repeat: every command it emits has an idempotent consumer.
   */
  async reconcile(trx, orderId, metadata = {}) {
    const order = await orderRepository.findByIdForUpdate(trx, orderId);
    if (!order) return;

    if (DEAD.has(order.status)) {
      if (order.payment_status === 'AUTHORIZED') {
        await this._emit(trx, 'RefundPaymentCommand', { orderId, reason: order.status }, metadata);
      }
      if (order.inventory_status === 'RESERVED') {
        await this._emit(
          trx,
          'ReleaseInventoryCommand',
          { orderId, reason: order.status },
          metadata,
        );
      }
      // Nobody should be offered a dead order.
      await trx.query(`DELETE FROM delivery WHERE order_id = $1 AND status = 'waiting'`, [orderId]);
    } else if (order.status === OrderStatus.SEARCHING_DRIVER) {
      // Dispatch: a 'waiting' delivery is what drivers see and accept.
      await deliveryRepository.create(orderId, trx);
    }
  }

  async processInventoryReserved(event, trx) {
    const { orderId, order } = await this._lock(trx, event);
    const metadata = extractTraceMetadata(event);

    await this._learn(trx, order, 'inventory_status', 'PENDING', 'RESERVED');

    if (order.status === OrderStatus.CREATED && order.payment_status === 'PENDING') {
      const amount = Number(order.total);
      await this._emit(
        trx,
        'PaymentRequested',
        {
          orderId,
          amount,
          amountVnd: amount,
          currency: 'VND',
          paymentMethod: order.payment_method || 'CARD',
        },
        metadata,
      );
    }

    await this.reconcile(trx, orderId, metadata);
  }

  async processInventoryReleased(event, trx) {
    const { orderId, order } = await this._lock(trx, event);
    await this._learn(trx, order, 'inventory_status', 'RESERVED', 'RELEASED');
    await this.reconcile(trx, orderId, extractTraceMetadata(event));
  }

  async processPaymentAuthorized(event, trx) {
    const { orderId, order } = await this._lock(trx, event);
    const metadata = extractTraceMetadata(event);

    await this._learn(trx, order, 'payment_status', 'PENDING', 'AUTHORIZED');

    // The order stays CREATED until the restaurant accepts. A late authorization on a
    // dead order is refunded by reconcile.
    await this.reconcile(trx, orderId, metadata);
  }

  async processPaymentRefunded(event, trx) {
    const { orderId, order } = await this._lock(trx, event);
    await this._learn(trx, order, 'payment_status', 'AUTHORIZED', 'REFUNDED');
    await this.reconcile(trx, orderId, extractTraceMetadata(event));
  }

  /** type: 'InventoryFailed' | 'PaymentFailed' -> CREATED -> FAILED (SYSTEM) + compensation. */
  async processFailure(event, trx, type) {
    const { orderId, order } = await this._lock(trx, event);
    const metadata = extractTraceMetadata(event);
    const reason = event.payload?.reason || type || 'Unknown failure';

    if (type === 'InventoryFailed') {
      await this._learn(trx, order, 'inventory_status', 'PENDING', 'FAILED');
    } else if (type === 'PaymentFailed') {
      await this._learn(trx, order, 'payment_status', 'PENDING', 'FAILED');
    }

    if (order.status === OrderStatus.CREATED) {
      await this.changeOrderStatus(
        orderId,
        OrderStatus.FAILED,
        { role: 'system', actionType: 'SAGA_FAILURE', reason },
        null,
        trx,
      );
      await this._emit(trx, 'OrderFailed', { orderId, reason }, metadata);
    } else {
      await this.reconcile(trx, orderId, metadata);
    }
  }

  // --- INTERNAL EMITTERS ---

  /** Validated outbox insert; payload is stored plain (consumers read event.payload.orderId). */
  async _emit(trx, eventType, payload, metadata = {}) {
    if (!payload.orderId) throw new ValidationError(`${eventType} needs orderId`);
    const traceId = metadata.traceId;
    const event = EventFactory.create(
      eventType,
      'Order',
      payload.orderId,
      payload, // traceId travels in the envelope, not the payload (v1 schemas are closed)
      UUID_RE.test(payload.orderId) ? payload.orderId : null, // saga correlation = order
      traceId,
    );
    eventValidator.init();
    eventValidator.validate(event);

    const traceHeaders = {};
    propagation.inject(otelContext.active(), traceHeaders);

    await trx.query(
      `INSERT INTO outbox_events (
         event_type, event_version, aggregate_type, aggregate_id, payload, metadata, status
       ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [
        eventType,
        1,
        'Order',
        payload.orderId,
        JSON.stringify(event.payload),
        JSON.stringify({
          ...traceHeaders,
          traceId,
          correlationId: event.correlationId,
          causationId: metadata.causationId,
        }),
      ],
    );
  }
}
