import { EventPublisher } from '@foodiego/contracts';
import { context, propagation } from '@opentelemetry/api';

export class OrderEventPublisher extends EventPublisher {
  /**
   * Stores the plain business payload (consumers read event.payload.orderId),
   * not the serialized envelope.
   */
  async insertOutbox(outboxRecord, transaction) {
    const traceHeaders = {};
    propagation.inject(context.active(), traceHeaders);

    const evt = JSON.parse(outboxRecord.payload);

    const metadata = {
      ...traceHeaders,
      traceId: evt.traceId,
      correlationId: evt.correlationId || outboxRecord.aggregateId,
    };

    await transaction.query(
      `
      INSERT INTO outbox_events (
        event_type, event_version, aggregate_type, aggregate_id, payload, metadata, status
      ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
      `,
      [
        outboxRecord.eventType,
        1,
        outboxRecord.aggregateType,
        outboxRecord.aggregateId,
        JSON.stringify(evt.payload),
        JSON.stringify(metadata),
      ],
    );
  }
}
