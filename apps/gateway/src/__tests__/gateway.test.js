import http from 'node:http';
import { signJwt } from '@foodiego/shared-auth';
import { createApp } from '../app.js';

const SECRET = 'test-secret';
const tok = (claims = { id: 'u1', role: 'customer' }) => signJwt(claims, SECRET);
const listen = (handler) =>
  new Promise((r) => {
    const s = http.createServer(handler).listen(0, () => r(s));
  });
const url = (s) => `http://127.0.0.1:${s.address().port}`;

let seen, upstream, gw, chat;
const chatState = { mode: 'ok' };

beforeAll(async () => {
  upstream = await listen((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen = { url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() };
      res.setHeader('access-control-allow-origin', '*'); // like the real services
      if (req.url.endsWith('/orders/denied')) res.statusCode = 403;
      res.setHeader('content-type', 'application/json');
      res.end('{"ok":true}');
    });
  });
  chat = await listen((req, res) => {
    if (chatState.mode === 'hang') return; // never answers
    if (chatState.mode === 'err') {
      res.statusCode = 500;
      return res.end('boom');
    }
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        internal: req.headers['x-internal-token'],
        role: req.headers['x-user-role'],
        url: req.url,
      }),
    );
  });
  const u = url(upstream);
  const app = createApp({
    env: {
      JWT_SECRET: SECRET,
      ALLOWED_ORIGINS: 'http://localhost:8080',
      INTERNAL_SERVICE_TOKEN: 'tkn',
      CHAT_REVIEW_URL: url(chat),
      IDENTITY_SERVICE_URL: u,
      RESTAURANT_SERVICE_URL: u,
      ORDER_SERVICE_URL: u,
      PAYMENT_SERVICE_URL: u,
    },
    chat: { timeoutMs: 100, resetMs: 300 },
  });
  gw = await listen(app);
});
afterAll(() =>
  Promise.all(
    [gw, upstream, chat].map(
      (s) =>
        new Promise((r) => {
          s.closeAllConnections?.();
          s.close(r);
        }),
    ),
  ),
);

const call = (path, opts = {}) => fetch(url(gw) + path, opts);
const bearer = (t = tok()) => ({ authorization: `Bearer ${t}` });

test('401 without or with bad token', async () => {
  expect((await call('/api/v1/orders')).status).toBe(401);
  expect((await call('/api/v1/orders', { headers: bearer('a.b.c') })).status).toBe(401);
  expect(
    (
      await call('/api/v1/orders', {
        headers: bearer(signJwt({ id: 'x', role: 'admin' }, 'wrong')),
      })
    ).status,
  ).toBe(401);
});

test('orders route unaffected with valid token; identity from token, spoof stripped', async () => {
  const r = await call('/api/v1/orders/checkout', {
    method: 'POST',
    headers: {
      ...bearer(),
      'content-type': 'application/json',
      'x-user-role': 'ADMIN',
      'x-actor-role': 'ADMIN',
      'x-user-id': 'evil',
      'x-internal-token': 'evil',
    },
    body: JSON.stringify({ actorRole: 'ADMIN', a: 1 }),
  });
  expect(r.status).toBe(200);
  expect(seen.url).toBe('/api/v1/orders/checkout');
  expect(seen.headers['x-user-role']).toBe('CUSTOMER');
  expect(seen.headers['x-user-id']).toBe('u1');
  expect(seen.headers['x-actor-role']).toBeUndefined();
  expect(seen.headers['x-internal-token']).toBeUndefined();
  expect(seen.headers.authorization).toMatch(/^Bearer /);
  expect(JSON.parse(seen.body)).toEqual({ a: 1 });
});

test('public routes open; spoofed headers stripped there too', async () => {
  for (const p of ['/api/v1/restaurants', '/api/v1/categories', '/api/v1/menus/items', '/health']) {
    expect((await call(p)).status).toBe(200);
  }
  expect(
    (
      await call('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-role': 'ADMIN' },
        body: '{}',
      })
    ).status,
  ).toBe(200);
  expect(seen.headers['x-user-role']).toBeUndefined();
  expect(
    (
      await call('/api/v1/menus/items', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      })
    ).status,
  ).toBe(401);
});

test('webhook passes raw body without JWT', async () => {
  const raw = '{"a": 1,  "b":2}';
  const r = await call('/api/v1/payments/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-signature': 'sig' },
    body: raw,
  });
  expect(r.status).toBe(200);
  expect(seen.url).toBe('/webhook/payment');
  expect(seen.body).toBe(raw);
  expect(seen.headers['x-signature']).toBe('sig');
});

test('CORS allow and deny', async () => {
  const ok = await call('/health', { headers: { origin: 'http://localhost:8080' } });
  expect(ok.headers.get('access-control-allow-origin')).toBe('http://localhost:8080');
  const bad = await call('/health', { headers: { origin: 'http://evil.com' } });
  expect(bad.headers.get('access-control-allow-origin')).toBeNull();
});

test('chat: forwards role + internal token; down -> fast 503 CHAT_DEGRADED, breaker opens, recovers', async () => {
  const r = await call('/api/v1/chat/o1/messages', { headers: bearer() });
  expect(await r.json()).toEqual({ internal: 'tkn', role: 'customer', url: '/chat/o1/messages' });
  expect((await call('/api/v1/chat/o1/messages')).status).toBe(401);
  expect(
    (
      await call('/api/v1/reviews', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      })
    ).status,
  ).toBe(401);
  const pub = await (
    await call('/api/v1/reviews?restaurantId=r1', { headers: { 'x-user-role': 'ADMIN' } })
  ).json();
  expect(pub).toEqual({ internal: 'tkn', role: 'guest', url: '/reviews?restaurantId=r1' });

  chatState.mode = 'hang';
  for (let i = 0; i < 3; i++) {
    const t = Date.now();
    const d = await call('/api/v1/reviews/x', { headers: bearer() });
    expect(d.status).toBe(503);
    expect((await d.json()).code).toBe('CHAT_DEGRADED');
    expect(Date.now() - t).toBeLessThan(600);
  }
  expect((await (await call('/health')).json()).chatBreaker).toBe('open');
  const t = Date.now();
  expect((await call('/api/v1/chat/o1/messages', { headers: bearer() })).status).toBe(503);
  expect(Date.now() - t).toBeLessThan(50); // short-circuited, no upstream call

  chatState.mode = 'ok';
  await new Promise((r2) => setTimeout(r2, 350));
  expect((await call('/api/v1/chat/o1/messages', { headers: bearer() })).status).toBe(200);
  expect((await (await call('/health')).json()).chatBreaker).toBe('closed');
});

test('valid signature but missing id or unknown role -> 401', async () => {
  for (const c of [{ role: 'customer' }, { id: 'u1' }, { id: 'u1', role: 'hacker' }]) {
    expect((await call('/api/v1/orders', { headers: bearer(tok(c)) })).status).toBe(401);
  }
});

test('webhook path variants stay public with exact raw bytes', async () => {
  const raw = '{"a": 1,  "b":2}';
  for (const p of [
    '/api/v1/payments/webhook/',
    '/API/V1/Payments/Webhook',
    '/api/v1/payments/webhook?x=1',
  ]) {
    const r = await call(p, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    });
    expect(r.status).toBe(200);
    expect(seen.body).toBe(raw);
    expect(seen.url).toMatch(/^\/webhook\/payment/);
  }
});

test('chat upstream 5xx -> 503 CHAT_DEGRADED', async () => {
  chatState.mode = 'err';
  const r = await call('/api/v1/chat/o1/messages', { headers: bearer() });
  expect(r.status).toBe(503);
  expect((await r.json()).code).toBe('CHAT_DEGRADED');
  chatState.mode = 'ok';
});

test('proxy upstream down -> 503 Service unavailable', async () => {
  const dead = await listen(() => {});
  const port = dead.address().port;
  await new Promise((r) => dead.close(r));
  const app = createApp({
    env: {
      JWT_SECRET: SECRET,
      ORDER_SERVICE_URL: `http://127.0.0.1:${port}`,
      IDENTITY_SERVICE_URL: url(upstream),
      RESTAURANT_SERVICE_URL: url(upstream),
      PAYMENT_SERVICE_URL: url(upstream),
    },
  });
  const g = await listen(app);
  const r = await fetch(url(g) + '/api/v1/orders', { headers: bearer() });
  expect(r.status).toBe(503);
  expect((await r.json()).message).toBe('Service unavailable');
  g.close();
});

test('refuses default secret in production', () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    expect(() =>
      createApp({
        env: {
          NODE_ENV: 'production',
          JWT_SECRET: 'supersecretjwtkey',
          INTERNAL_SERVICE_TOKEN: 'x',
        },
      }),
    ).toThrow();
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('upstream CORS headers never override the gateway allow-list', async () => {
  const get = (origin) => call('/api/v1/restaurants', { headers: { origin } });
  const bad = await get('http://evil.example');
  expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  const good = await get('http://localhost:8080');
  expect(good.headers.get('access-control-allow-origin')).toBe('http://localhost:8080');
});

test('GET /payments/:orderId is proxied without /api/v1, only if the caller may read the order', async () => {
  const ok = await call('/api/v1/payments/o-1', {
    headers: { ...bearer(), 'x-internal-token': 'evil' },
  });
  expect(ok.status).toBe(200);
  expect(seen.url).toBe('/payments/o-1');
  expect(seen.headers['x-internal-token']).toBe('tkn');
  const denied = await call('/api/v1/payments/denied', { headers: bearer() });
  expect(denied.status).toBe(403);
  expect(seen.url).toBe('/api/v1/orders/denied');
});
