import { EventConsumer, RabbitMQAdapter } from '@foodiego/rabbit';
import pool from '../config/database.js';
import { InventoryService } from '../application/InventoryService.js';
import { logger } from '../context.js';

class InventoryCommandConsumer extends EventConsumer {
  constructor(inventoryService) {
    super();
    this.inventoryService = inventoryService;
  }

  async handle(event) {
    const orderId = event.payload?.orderId || event.aggregateId;
    logger.info({ eventId: event.eventId, orderId }, `Processing ${this.getEventType()}`);
    await this.run({ ...event.payload, orderId }, event.correlationId, event.metadata?.traceId);
  }
}

export class ReserveInventoryCommandConsumer extends InventoryCommandConsumer {
  getEventType() {
    return 'ReserveInventoryCommand';
  }
  run(...a) {
    return this.inventoryService.handleReserveCommand(...a);
  }
}

export class ReleaseInventoryCommandConsumer extends InventoryCommandConsumer {
  getEventType() {
    return 'ReleaseInventoryCommand';
  }
  run(...a) {
    return this.inventoryService.handleReleaseCommand(...a);
  }
}

export class ConfirmInventoryCommandConsumer extends InventoryCommandConsumer {
  getEventType() {
    return 'ConfirmInventoryCommand';
  }
  run(...a) {
    return this.inventoryService.handleConfirmCommand(...a);
  }
}

export async function startConsumers() {
  const inventoryService = new InventoryService();
  const rabbitMQ = new RabbitMQAdapter(
    process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672',
  );

  await rabbitMQ.registerConsumer(new ReserveInventoryCommandConsumer(inventoryService), pool);
  await rabbitMQ.registerConsumer(new ReleaseInventoryCommandConsumer(inventoryService), pool);
  await rabbitMQ.registerConsumer(new ConfirmInventoryCommandConsumer(inventoryService), pool);

  logger.info('Event Consumers started successfully');
}
