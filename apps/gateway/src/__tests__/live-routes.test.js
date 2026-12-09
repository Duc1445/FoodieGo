import http from 'node:http';
import { signJwt } from '@foodiego/shared-auth';
import { createApp } from '../app.js';

const SECRET = 'test-secret';
const tok = (id) => signJwt({ id, role: 'driver' }, SECRET);
const listen = (handler) =>
  new Promise((r) => {
    const s = http.createServer(handler).listen(0, () => r(s));
  });
const url = (s) => `http://127.0.0.1:${s.address().port}`;
const stub = (name) =>
  listen((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ name, url: req.url }));
  });

let servers, gw;
beforeAll(async () => {
  servers = {
    location: await stub('location'),
    dispatch: await stub('dispatch'),
    order: await stub('order'),
    other: await stub('other'),
  };
  const o = url(servers.other);
  gw = await listen(
    createApp({
      env: {
        JWT_SECRET: SECRET,
        INTERNAL_SERVICE_TOKEN: 'tkn',
        LOCATION_SERVICE_URL: url(servers.location),
        DISPATCH_SERVICE_URL: url(servers.dispatch),
        ORDER_SERVICE_URL: url(servers.order),
        IDENTITY_SERVICE_URL: o,
        RESTAURANT_SERVICE_URL: o,
        PAYMENT_SERVICE_URL: o,
        AUTH_RATE_LIMIT_MAX: '3',
      },
    }),
  );
});
afterAll(() =>
  Promise.all(
    [gw, ...Object.values(servers)].map(
      (s) =>
        new Promise((r) => {
          s.closeAllConnections?.();
          s.close(r);
        }),
    ),
  ),
);

const get = (p, t = tok('d1'), opts = {}) =>
  fetch(url(gw) + p, { headers: { authorization: `Bearer ${t}` }, ...opts });

test.each([
  ['/api/v1/location/me', 'location'],
  ['/api/v1/dispatch/offers/current', 'dispatch'],
  ['/api/v1/admin/live/snapshot?city=danang', 'dispatch'],
  ['/api/v1/rides', 'order'],
  ['/api/v1/rides/quote', 'order'],
])('%s -> %s', async (p, who) => {
  expect((await (await get(p)).json()).name).toBe(who);
});

test('new routes require auth', async () => {
  expect((await fetch(url(gw) + '/api/v1/location/me')).status).toBe(401);
});

test('/internal is not reachable through the gateway', async () => {
  expect((await get('/internal/orders/1')).status).toBe(404);
  expect((await get('/api/v1/internal/orders/1')).status).toBe(404);
});

test('300 pings from one IP with 300 tokens are not rate limited', async () => {
  const codes = [];
  for (let i = 0; i < 300; i++) codes.push((await get('/api/v1/location/me', tok(`d${i}`))).status);
  expect(codes.filter((c) => c === 429)).toHaveLength(0);
});

test('auth limit is configurable via AUTH_RATE_LIMIT_MAX', async () => {
  const codes = [];
  for (let i = 0; i < 5; i++)
    codes.push((await fetch(url(gw) + '/api/v1/auth/login', { method: 'POST' })).status);
  expect(codes.slice(0, 3)).not.toContain(429);
  expect(codes.slice(3)).toEqual([429, 429]);
});
