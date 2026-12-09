import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createProxyMiddleware, fixRequestBody } from 'http-proxy-middleware';
import { normPath, authGuard, stripActorRole, corsOptions, resolveSecret } from './security.js';
import { createChatProxy } from './chat-breaker.js';

const noop = { info() {}, error() {}, warn() {} };

export function createApp({
  env = process.env,
  logger = noop,
  metrics = null,
  chat = {},
  requestLogger = null,
} = {}) {
  const app = express();
  const secret = resolveSecret(env.JWT_SECRET);
  const internalToken = env.INTERNAL_SERVICE_TOKEN || 'dev-only-internal-token';
  if (env.NODE_ENV === 'production' && internalToken === 'dev-only-internal-token') {
    throw new Error('Refusing to start with default internal token');
  }
  const origins = (env.ALLOWED_ORIGINS || 'http://localhost:8080,http://localhost')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const chatProxy = createChatProxy({
    url: env.CHAT_REVIEW_URL || 'http://chat-review-service:3006',
    internalToken,
    ...chat,
  });

  app.use(helmet());
  app.use(cors(corsOptions(origins)));
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 5000,
      // GPS pings (2/s per driver) are throttled per driver by location-service, not per IP.
      skip: (req) => normPath(req.originalUrl).startsWith('/api/v1/location'),
      message: { success: false, message: 'Too many requests, please try again later.' },
    }),
  );
  if (requestLogger) app.use(requestLogger);
  if (metrics) app.use(metrics.httpMiddleware());

  app.get('/health', (_req, res) =>
    res.json({ status: 'ok', service: 'gateway', chatBreaker: chatProxy.state() }),
  );
  if (metrics) {
    app.get('/metrics', async (_req, res) => {
      res.set('Content-Type', metrics.contentType);
      res.end(await metrics.getMetrics());
    });
  }

  app.use('/api/v1', authGuard(secret));
  // Webhook keeps its raw body (HMAC); every other JSON body is parsed so actorRole can be stripped.
  const json = express.json({ limit: '1mb' });
  app.use((req, res, next) =>
    normPath(req.originalUrl) === '/api/v1/payments/webhook' ? next() : json(req, res, next),
  );
  app.use(stripActorRole);

  const proxy = (target, extra = {}) =>
    createProxyMiddleware({
      target,
      changeOrigin: true,
      ...extra,
      onProxyReq: fixRequestBody,
      // Services behind the gateway answer with their own `*` CORS headers; only the gateway decides.
      onProxyRes: (up) => {
        for (const h of Object.keys(up.headers))
          if (h.startsWith('access-control-')) delete up.headers[h];
      },
      onError: (err, _req, res) => {
        logger.error({ err, target }, 'Proxy error');
        res.status(503).json({ success: false, message: 'Service unavailable' });
      },
    });

  const identity = env.IDENTITY_SERVICE_URL,
    restaurant = env.RESTAURANT_SERVICE_URL,
    order = env.ORDER_SERVICE_URL,
    payment = env.PAYMENT_SERVICE_URL;
  app.use(['/api/v1/chat', '/api/v1/reviews'], chatProxy.handler);
  app.use(
    '/api/v1/payments/webhook',
    proxy(payment, {
      pathRewrite: (p) => p.replace(/^[^?]*/, env.PAYMENT_WEBHOOK_PATH || '/webhook/payment'),
    }),
  );
  app.use(
    '/api/v1/auth',
    rateLimit({
      windowMs: 60 * 1000,
      max: Number(env.AUTH_RATE_LIMIT_MAX) || 400,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, message: 'Too many login attempts, please try again later.' },
    }),
  );
  app.use(
    ['/api/v1/auth', '/api/v1/users', '/api/v1/admin/users', '/api/v1/admin/merchants'],
    proxy(identity),
  );
  app.use(
    ['/api/v1/admin/restaurants', '/api/v1/categories', '/api/v1/restaurants'],
    proxy(restaurant),
  );
  app.use(
    '/api/v1/menus',
    rateLimit({
      windowMs: 60 * 1000,
      max: 1000,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        message: 'Too many search requests from this IP, please try again after a minute',
      },
    }),
    proxy(restaurant),
  );
  app.use(
    [
      '/api/v1/admin/orders',
      '/api/v1/admin/stats',
      '/api/v1/orders',
      '/api/v1/rides',
      '/api/v1/cart',
      '/api/v1/delivery',
      '/api/v1/promotions',
      '/api/v1/support',
    ],
    proxy(order),
  );
  app.use('/api/v1/location', proxy(env.LOCATION_SERVICE_URL || 'http://location-service:3007'));
  app.use(
    ['/api/v1/dispatch', '/api/v1/admin/live'],
    proxy(env.DISPATCH_SERVICE_URL || 'http://dispatch:3008'),
  );
  // A payment is readable by whoever may read its order: order-service decides.
  const canReadOrder = async (req, res, next) => {
    try {
      const r = await fetch(`${order}/api/v1/orders/${encodeURIComponent(req.params.orderId)}`, {
        headers: { authorization: req.headers.authorization },
        signal: AbortSignal.timeout(3000),
      });
      if (r.ok) return next();
      return res
        .status(r.status >= 500 ? 503 : r.status)
        .json({ success: false, message: 'Payment not accessible' });
    } catch {
      return res.status(503).json({ success: false, message: 'Service unavailable' });
    }
  };
  app.get(
    '/api/v1/payments/:orderId',
    canReadOrder,
    proxy(payment, {
      pathRewrite: { '^/api/v1': '' },
      headers: { 'x-internal-token': internalToken },
    }),
  );

  // Dashboard aggregation across identity, restaurant and order services.
  app.get('/api/v1/admin/dashboard', async (req, res) => {
    const headers = req.headers.authorization ? { Authorization: req.headers.authorization } : {};
    const fetchJson = async (url) => {
      try {
        const r = await fetch(url, { headers });
        return r.ok ? r.json() : null;
      } catch {
        return null;
      }
    };
    const [u, o, r] = await Promise.all([
      fetchJson(`${identity}/api/v1/admin/stats`),
      fetchJson(`${order}/api/v1/admin/stats`),
      fetchJson(`${restaurant}/api/v1/admin/restaurants/stats`),
    ]);
    const us = u?.data || {},
      os = o?.data || {},
      rs = r?.data || {};
    res.json({
      success: true,
      data: {
        total_users: us.total_users ?? 0,
        total_customers: us.total_customers ?? 0,
        total_merchants: us.total_merchants ?? 0,
        total_drivers: us.total_drivers ?? 0,
        total_admins: us.total_admins ?? 0,
        active_drivers: us.approved_drivers ?? 0,
        api_health: 'Healthy',
        api_uptime: process.uptime(),
        total_tickets: os.total_tickets ?? 0,
        open_tickets: os.open_tickets ?? 0,
        closed_tickets: os.closed_tickets ?? 0,
        resolved_tickets: os.closed_tickets ?? 0,
        active_restaurants: rs.approved_restaurants ?? 0,
      },
    });
  });

  app.post('/api/analytics/events', express.json(), (req, res) => {
    const { event, data } = req.body || {};
    logger.info({ event, data }, 'Analytics event received');
    res.json({ success: true, message: 'Event logged' });
  });

  app.use((_req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
  return app;
}
