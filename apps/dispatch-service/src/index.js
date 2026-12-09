import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadCities } from '@foodiego/geo';
import { createRedis, keys } from '@foodiego/realtime';
import { RabbitMQAdapter } from '@foodiego/rabbit';
import { createApp } from './app.js';
import { createMetrics } from './metrics.js';
import { createOrderClient } from './order-client.js';
import { createQueue } from './queue.js';
import { createMatcher, createWorker } from './matcher.js';
import { createOffers } from './offers.js';
import { createSurge } from './surge.js';
import { createSweepers } from './sweepers.js';
import { createSnapshot } from './snapshot.js';
import { createIntake } from './intake.js';
import { createDemo } from './demo.js';

const instance = process.env.INSTANCE_ID || 'dispatch-1';
const port = Number(process.env.PORT || 3008);
const here = path.dirname(fileURLToPath(import.meta.url));
const citiesFile = process.env.CITIES_FILE || path.resolve(here, '../../../config/cities.json');

const redis = createRedis();
const cities = loadCities(citiesFile);
const metrics = createMetrics();
const order = createOrderClient({
  baseUrl: process.env.ORDER_SERVICE_URL || 'http://order-service:3003',
  token: process.env.INTERNAL_SERVICE_TOKEN || 'dev-only-internal-token',
});
const queue = createQueue(redis);
const matcher = createMatcher({ redis, cities });
const offers = createOffers({ redis, queue, order, cities, metrics });
const worker = createWorker({ queue, matcher, offers, instance });
const surge = createSurge({ redis, queue, cities, metrics });
const sweepers = createSweepers({ redis, cities, offers, order, metrics });
const intake = createIntake({ redis, queue, offers, order });
const demo = createDemo({ redis, cities, instance, exitFn: () => process.exit(137) });
const demoMode = process.env.DEMO_MODE === 'true';
if (demoMode) demo.listen(redis.duplicate());

// Self-rescheduling loops: never overlap, errors counted per loop.
const every = (loop, ms, fn) => {
  const run = async () => {
    try {
      await fn(Date.now());
    } catch (err) {
      metrics.inc('dispatch_errors_total', { loop });
      console.error(`[${instance}] ${loop}:`, err.message);
    }
    setTimeout(run, ms).unref?.();
  };
  run();
};

every('heartbeat', 1000, (now) => redis.set(keys.dispatchHb(instance), now, 'PX', 3000));
every('worker', 200, (now) =>
  worker.tick(now, () => metrics.inc('dispatch_errors_total', { loop: 'job' })),
);
every('reclaim', 500, async (now) => {
  const n = await queue.reclaimExpired(now);
  if (n) metrics.inc('dispatch_reclaims_total', undefined, n);
});
every('offers', 500, (now) => offers.expireOffers(now));
every('surge', 3000, (now) => surge.computeAll(now));
every('sweeper', 5000, (now) => sweepers.sweepDrivers(now));
every('stuck', 30000, (now) => sweepers.sweepStuck(now));

// Startup reconcile (order-service may still be booting): retry until it works.
(async () => {
  for (;;) {
    try {
      console.log(`[${instance}] reconciled ${await intake.reconcile()} searching orders`);
      break;
    } catch (err) {
      console.error(`[${instance}] reconcile failed:`, err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
})();

intake.start(new RabbitMQAdapter(process.env.RABBITMQ_URL)).catch((err) => {
  console.error(`[${instance}] intake failed`, err);
  process.exit(1);
});

const snapshot = createSnapshot({ redis, queue, cities });
createApp({ instance, offers, snapshot, cities, demo, demoMode, metrics }).listen(port, () =>
  console.log(`[${instance}] dispatch-service on :${port}`),
);
