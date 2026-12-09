import { OrderRepository } from '../repositories/order.repository.js';
import { NotFoundError, AuthorizationError, ConflictError, ValidationError } from '@foodiego/core';
import { EventFactory, eventValidator } from '@foodiego/contracts';
import { OrderStateMachine, OrderStatus, isCash } from '../../checkout/state/order.state.js';
import * as deliveryRepository from '../../delivery/repositories/delivery.repository.js';
import { CheckoutRepository } from '../../checkout/repositories/checkout.repository.js';
import pool from '../../../config/database.js';
import { httpError } from '../../../config/http-error.js';
import { incOrderStatus } from '../../../config/metrics.js';
import { publishOrderStatus } from '../../../config/realtime.js';
import { context as otelContext, propagation } from '@opentelemetry/api';

const orderRepository = new OrderRepository();
const checkoutRepo = new CheckoutRepository();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DEAD = new Set([OrderStatus.CANCELLED, OrderStatus.FAILED]);
const ACTOR_ROLES = new Set(['system', 'merchant', 'admin', 'driver', 'customer', 'dispatcher']);
const RIDE_CANCELLABLE = new Set([OrderStatus.SEARCHING_DRIVER, OrderStatus.ASSIGNED]);
const DELIVERY_ROW = { PICKED_UP: 'picked_up', DELIVERED: 'delivered' };
const pt = (lat, lng) =>
  lat == null || lng == null ? null : { lat: Number(lat), lng: Number(lng) };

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
      merchantUserIds: o.serviceType === 'RIDE' ? [] : o.merchantUserIds,
      serviceType: o.serviceType,
      cityId: o.cityId,
      pickup: o.pickup,
      dropoff: o.dropoff,
      userId: o.userId,
      distanceM: o.distanceM,
      deliveryFee: Number(o.deliveryFee),
      total: Number(o.total),
      paymentMethod: o.paymentMethod,
      restaurantName: o.restaurantName,
    };
  }

  /** Who may watch an order live (realtime-gateway). */
  async getParticipants(orderId) {
    const o = await orderRepository.findOrderDetailById(orderId);
    return o ? { orderId: o.id, userId: o.userId, driverId: o.driverId } : null;
  }

  listSearching() {
    return orderRepository.findSearching();
  }

  /** Runs fn inside the caller's transaction, or opens (and commits) its own. */
  async _inTx(trx, fn) {
    if (trx) return fn(trx);
    const client = await pool.connect();
    client.__afterCommit = [];
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      for (const cb of client.__afterCommit) cb();
      return out;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.__afterCommit = null;
      client.release();
    }
  }

  /** Runs cb once the transaction has committed (cb must never throw). */
  _afterCommit(tx, cb) {
    if (tx.__afterCommit) tx.__afterCommit.push(cb);
    // ponytail: caller owns the commit (saga consumers); assume it lands within 100 ms.
    else setTimeout(cb, 100).unref?.();
  }

  async changeOrderStatus(orderId, newStatus, context = {}, outboxEvent = null, trx = null) {
    const {
      role = 'system',
      actorId = null,
      actionType = null,
      reason = null,
      fencingToken = null,
      driverId = null,
    } = context;

    if (!ACTOR_ROLES.has(role)) {
      throw new AuthorizationError('Unknown actor role');
    }

    return this._inTx(trx, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) {
        throw new NotFoundError('Order not found');
      }

      // Fenced write: a dispatcher holding an older token lost the race (checked under the row lock).
      if (
        fencingToken != null &&
        Number(order.dispatch_fencing_token ?? 0) >= Number(fencingToken)
      ) {
        throw httpError(409, 'STALE_FENCING_TOKEN', 'A newer dispatch decision already exists');
      }

      const machine = new OrderStateMachine(order.status);
      const verdict = machine.verdict(newStatus, role);
      if (!verdict.allowed) {
        if (verdict.code === 'FORBIDDEN_ROLE') throw new AuthorizationError(verdict.message);
        throw httpError(409, verdict.code, verdict.message);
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

      // Dispatch-owned columns: who drives, the fencing token, when the search (re)started.
      const assigning = newStatus === OrderStatus.ASSIGNED && driverId;
      const requeue =
        order.status === OrderStatus.ASSIGNED && newStatus === OrderStatus.SEARCHING_DRIVER;
      const nextDriver = assigning ? driverId : requeue ? null : undefined;
      if (nextDriver !== undefined || fencingToken != null) {
        await orderRepository.setDispatch(tx, orderId, {
          driverId: nextDriver,
          fencingToken,
          searchStarted: requeue,
        });
      }
      if (assigning) await deliveryRepository.createAssigned(orderId, driverId, tx);
      if (requeue) await deliveryRepository.removeByOrder(orderId, tx);

      const serviceType = order.service_type || 'FOOD';
      const currentDriver = nextDriver === undefined ? order.driver_id : nextDriver;
      const dropoff = pt(order.dropoff_lat, order.dropoff_lng);
      await this._emit(tx, 'OrderStatusChanged', {
        orderId,
        fromState: order.status,
        toState: newStatus,
        actorRole: role.toUpperCase(),
        ...(reason ? { reason: String(reason) } : {}),
        serviceType,
        ...(order.city_id ? { cityId: order.city_id } : {}),
        ...(currentDriver ? { driverId: currentDriver } : {}),
        ...(dropoff ? { dropoffLat: dropoff.lat, dropoffLng: dropoff.lng } : {}),
      });

      // Cash is collected by the driver at hand-over; payment-service records it.
      if (newStatus === OrderStatus.DELIVERED && isCash(order.payment_method)) {
        await this._emit(tx, 'CashCollected', {
          orderId,
          amount: Number(order.total),
          currency: 'VND',
          driverId: String(currentDriver || actorId || ''),
        });
      }
      // Goods already picked up are not returned to stock.
      if (order.status === OrderStatus.PICKED_UP && newStatus === OrderStatus.CANCELLED) {
        await this._learn(tx, order, 'inventory_status', 'RESERVED', 'CONSUMED');
      }

      incOrderStatus(newStatus, serviceType);
      const watchers = [...new Set([order.driver_id, currentDriver].filter(Boolean))];
      this._afterCommit(tx, () =>
        publishOrderStatus(
          {
            orderId,
            cityId: order.city_id ?? null,
            serviceType,
            from: order.status,
            to: newStatus,
            ...(currentDriver ? { driverId: currentDriver } : {}),
            pickup: pt(order.pickup_lat, order.pickup_lng),
          },
          watchers,
        ),
      );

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
        const ride = order.service_type === 'RIDE';
        // Customer rule: food only while CREATED and before the restaurant accepted;
        // a ride until the driver has the passenger.
        if (ride && !RIDE_CANCELLABLE.has(order.status) && order.status !== OrderStatus.CREATED) {
          throw httpError(
            409,
            'INVALID_TRANSITION',
            `Ride can no longer be cancelled in state ${order.status}`,
          );
        }
        if (!ride && order.merchant_accepted_at) {
          throw Object.assign(new ConflictError('The restaurant already accepted this order'), {
            code: 'MERCHANT_ALREADY_ACCEPTED',
          });
        }
        if (!ride && order.status !== OrderStatus.CREATED) {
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
      const cod = isCash(order.payment_method);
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

  // --- DRIVER / DISPATCH / ADMIN ---

  /** The assigned driver moves their own order to PICKED_UP or DELIVERED. */
  async driverStatus(orderId, driverId, status) {
    if (!DELIVERY_ROW[status]) {
      throw httpError(400, 'INVALID_STATUS', 'status must be PICKED_UP or DELIVERED');
    }
    return this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (!order.driver_id || order.driver_id !== driverId) {
        throw httpError(403, 'NOT_YOUR_ORDER', 'This order belongs to another driver');
      }
      if (order.status === status) return { id: orderId, status }; // replay
      await this.changeOrderStatus(
        orderId,
        status,
        { role: 'driver', actorId: driverId, actionType: 'DRIVER_STATUS' },
        null,
        tx,
      );
      await deliveryRepository.setStatusByOrder(orderId, DELIVERY_ROW[status], tx);
      return { id: orderId, status };
    });
  }

  /** dispatch-service: SEARCHING_DRIVER -> ASSIGNED, fenced. */
  async dispatchAssign(orderId, { driverId, fencingToken }) {
    await this.changeOrderStatus(orderId, OrderStatus.ASSIGNED, {
      role: 'dispatcher',
      actionType: 'DISPATCH_ASSIGN',
      driverId,
      fencingToken,
    });
    return this.getOrderDetail(orderId, null);
  }

  /** dispatch-service: SEARCHING_DRIVER -> FAILED (search timed out), fenced. */
  async dispatchFail(orderId, { reason, fencingToken }) {
    await this._inTx(null, async (tx) => {
      const why = String(reason || 'NO_DRIVER_FOUND');
      await this.changeOrderStatus(
        orderId,
        OrderStatus.FAILED,
        { role: 'dispatcher', actionType: 'DISPATCH_FAIL', reason: why, fencingToken },
        null,
        tx,
      );
      await this._emit(tx, 'OrderFailed', { orderId, reason: why });
    });
    return this.getOrderDetail(orderId, null);
  }

  /** dispatch-service: ASSIGNED -> SEARCHING_DRIVER (driver released or went silent), fenced. */
  async dispatchRequeue(orderId, { reason, fencingToken }) {
    await this.changeOrderStatus(orderId, OrderStatus.SEARCHING_DRIVER, {
      role: 'dispatcher',
      actionType: 'DISPATCH_REQUEUE',
      reason: String(reason || 'REQUEUED'),
      fencingToken,
    });
    return this.getOrderDetail(orderId, null);
  }

  /** Marks a PICKED_UP order that took too long; admin resolves it. Idempotent. */
  async flagStuck(orderId) {
    await this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (order.status !== OrderStatus.PICKED_UP) {
        throw httpError(
          409,
          'INVALID_TRANSITION',
          `Only PICKED_UP orders get flagged, not ${order.status}`,
        );
      }
      await orderRepository.setDispatch(tx, orderId, { stuck: true });
    });
    return this.getOrderDetail(orderId, null);
  }

  /** Admin closes a stuck PICKED_UP order: delivered, or cancelled with a reason. */
  async resolveStuck(orderId, { action, reason }, adminId) {
    if (action !== 'DELIVERED' && action !== 'CANCELLED') {
      throw httpError(400, 'INVALID_ACTION', 'action must be DELIVERED or CANCELLED');
    }
    if (action === 'CANCELLED' && !String(reason || '').trim()) {
      throw httpError(400, 'REASON_REQUIRED', 'A reason is required to cancel');
    }
    await this._inTx(null, async (tx) => {
      const order = await orderRepository.findByIdForUpdate(tx, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (order.status !== OrderStatus.PICKED_UP) {
        throw httpError(
          409,
          'INVALID_TRANSITION',
          `Only PICKED_UP orders can be resolved, not ${order.status}`,
        );
      }
      const why = String(reason || 'RESOLVED_BY_ADMIN');
      await this.changeOrderStatus(
        orderId,
        action,
        { role: 'admin', actorId: adminId, actionType: 'ADMIN_RESOLVE', reason: why },
        null,
        tx,
      );
      await orderRepository.setDispatch(tx, orderId, { stuck: false });
      if (action === 'CANCELLED') await this._emit(tx, 'OrderCancelled', { orderId, reason: why });
    });
    return this.getOrderDetail(orderId, null);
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
      await trx.query(
        `DELETE FROM delivery WHERE order_id = $1 AND status IN ('waiting', 'accepted')`,
        [orderId],
      );
    }
    // SEARCHING_DRIVER needs nothing here: dispatch-service polls /internal/dispatch/searching.
  }

  async processInventoryReserved(event, trx) {
    const { orderId, order } = await this._lock(trx, event);
    const metadata = extractTraceMetadata(event);

    await this._learn(trx, order, 'inventory_status', 'PENDING', 'RESERVED');

    if (isCash(order.payment_method)) {
      // Cash on delivery: nothing to authorize; the driver collects at the door.
      await this._learn(trx, order, 'payment_status', 'PENDING', 'COD_PENDING');
    } else if (order.status === OrderStatus.CREATED && order.payment_status === 'PENDING') {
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
