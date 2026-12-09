import express from 'express';
import { authJwt } from '@foodiego/realtime';
import { HttpError } from './offers.js';

export function createApp({
  instance,
  offers,
  snapshot,
  cities,
  demo,
  demoMode = false,
  metrics,
  now = Date.now,
}) {
  const app = express();
  app.use(express.json({ limit: '10kb' }));
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  app.get('/health', (_req, res) => res.json({ instance }));
  app.get('/metrics', (_req, res) => res.type('text/plain; version=0.0.4').send(metrics.render()));

  const driver = authJwt(['driver']);
  const admin = authJwt(['admin']);
  const base = '/api/v1/dispatch';

  app.get(
    `${base}/offers/current`,
    driver,
    wrap(async (req, res) =>
      res.json({ data: await offers.currentOffer(String(req.user.id), now()) }),
    ),
  );
  app.post(
    `${base}/offers/:orderId/accept`,
    driver,
    wrap(async (req, res) =>
      res.json({ data: await offers.accept(req.params.orderId, String(req.user.id), now()) }),
    ),
  );
  app.post(
    `${base}/offers/:orderId/decline`,
    driver,
    wrap(async (req, res) =>
      res.json({ data: await offers.decline(req.params.orderId, String(req.user.id), now()) }),
    ),
  );
  app.post(
    `${base}/orders/:orderId/release`,
    driver,
    wrap(async (req, res) =>
      res.json({ data: await offers.release(req.params.orderId, String(req.user.id), now()) }),
    ),
  );

  app.get(
    '/api/v1/admin/live/snapshot',
    admin,
    wrap(async (req, res) => {
      const city = req.query.city ? String(req.query.city) : undefined;
      if (city && !cities.get(city)) throw new HttpError(404, 'CITY_NOT_FOUND');
      res.json(await snapshot(city, now()));
    }),
  );
  app.get('/api/v1/admin/live/cities', admin, (_req, res) =>
    res.json(
      cities
        .list()
        .map(({ id, name, enabled, center, bbox }) => ({ id, name, enabled, center, bbox })),
    ),
  );

  // Demo endpoints do not exist unless DEMO_MODE=true.
  app.post(
    '/api/v1/admin/live/demo/:action',
    (req, res, next) =>
      demoMode
        ? next()
        : res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'Not found' }),
    admin,
    wrap(async (req, res) => {
      const r = await demo.run(req.params.action, req.body);
      res.status(r.status).json(r.body);
    }),
  );

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('[dispatch]', err);
    res
      .status(status)
      .json({
        success: false,
        code: err.code || 'INTERNAL',
        message: status >= 500 ? 'Internal error' : err.message,
      });
  });
  return app;
}
