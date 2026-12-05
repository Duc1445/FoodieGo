// Tracing MUST be initialized before any other imports.
import { initTracing } from '@foodiego/tracing';
initTracing();

import 'dotenv/config';
import { MetricsRegistry } from '@foodiego/metrics';
import { createLogger, requestLogger } from '@foodiego/logging';
import { createApp } from './app.js';

const logger = createLogger({ service: 'gateway' });
const app = createApp({
  logger,
  requestLogger: requestLogger(logger),
  metrics: new MetricsRegistry('gateway'),
});
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => logger.info({ port: PORT }, 'Gateway started'));

export default app;
