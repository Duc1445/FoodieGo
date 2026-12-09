import client from 'prom-client';
import { MetricsRegistry } from '@foodiego/metrics';

export const metrics = new MetricsRegistry('order-service');

// R9: order-status sync failures from the delivery flow (exposed on GET /metrics).
const syncFailures = metrics.registry
  ? new client.Counter({
      name: 'delivery_order_status_sync_failures_total',
      help: 'Delivery transitions whose order status change failed',
      labelNames: ['target_status'],
      registers: [metrics.registry],
    })
  : null;

export const incDeliverySyncFailure = (targetStatus) =>
  syncFailures?.inc({ target_status: targetStatus });

const statusTotal = metrics.registry
  ? new client.Counter({
      name: 'orders_status_total',
      help: 'Order status transitions',
      labelNames: ['to', 'service_type'],
      registers: [metrics.registry],
    })
  : null;

export const incOrderStatus = (to, serviceType = 'FOOD') =>
  statusTotal?.inc({ to, service_type: serviceType });

const rtFailures = metrics.registry
  ? new client.Counter({
      name: 'realtime_publish_failures_total',
      help: 'Realtime publishes that failed after commit',
      registers: [metrics.registry],
    })
  : null;

export const incRealtimeFailure = () => rtFailures?.inc();
