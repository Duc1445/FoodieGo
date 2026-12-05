import { EventConsumer, RabbitMQAdapter } from '@foodiego/rabbit';
import { OrderService } from '../modules/order/services/order.service.js';
import { logger } from '../config/logger.js';
import pool from '../config/database.js';

/**
 * Saga participants. Queue name = foodiego.queue.<class name>, so every class is distinct.
 * Idempotency: inbox (event_id, consumer) + business idempotency inside OrderService.
 */
class SagaConsumer extends EventConsumer {
  constructor(orderService) {
    super();
    this.orderService = orderService;
  }

  async handle(event, trx) {
    logger.info({ orderId: event.payload?.orderId, eventType: this.getEventType() }, 'Saga event');
    await this.run(event, trx);
  }
}

export class InventoryReservedConsumer extends SagaConsumer {
  getEventType() {
    return 'InventoryReserved';
  }
  run(e, trx) {
    return this.orderService.processInventoryReserved(e, trx);
  }
}

export class InventoryReservationFailedConsumer extends SagaConsumer {
  getEventType() {
    return 'InventoryReservationFailed';
  }
  run(e, trx) {
    return this.orderService.processFailure(e, trx, 'InventoryFailed');
  }
}

export class ReservationFailedConsumer extends SagaConsumer {
  getEventType() {
    return 'ReservationFailed';
  }
  run(e, trx) {
    return this.orderService.processFailure(e, trx, 'InventoryFailed');
  }
}

export class InventoryReleasedConsumer extends SagaConsumer {
  getEventType() {
    return 'InventoryReleased';
  }
  run(e, trx) {
    return this.orderService.processInventoryReleased(e, trx);
  }
}

export class PaymentAuthorizedConsumer extends SagaConsumer {
  getEventType() {
    return 'PaymentAuthorized';
  }
  run(e, trx) {
    return this.orderService.processPaymentAuthorized(e, trx);
  }
}

export class PaymentFailedConsumer extends SagaConsumer {
  getEventType() {
    return 'PaymentFailed';
  }
  run(e, trx) {
    return this.orderService.processFailure(e, trx, 'PaymentFailed');
  }
}

export class PaymentRefundedConsumer extends SagaConsumer {
  getEventType() {
    return 'PaymentRefunded';
  }
  run(e, trx) {
    return this.orderService.processPaymentRefunded(e, trx);
  }
}

export async function startConsumers() {
  const orderService = new OrderService();
  const rabbitMQ = new RabbitMQAdapter(
    process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  );

  try {
    for (const C of [
      InventoryReservedConsumer,
      InventoryReservationFailedConsumer,
      ReservationFailedConsumer,
      InventoryReleasedConsumer,
      PaymentAuthorizedConsumer,
      PaymentFailedConsumer,
      PaymentRefundedConsumer,
    ]) {
      await rabbitMQ.registerConsumer(new C(orderService), pool);
    }
    logger.info('Event Consumers started successfully');
  } catch (err) {
    logger.warn('Failed to start Event Consumers (RabbitMQ might be down).', err.message);
  }
}
