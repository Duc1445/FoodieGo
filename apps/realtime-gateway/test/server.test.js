import test from 'node:test';
import assert from 'node:assert/strict';
import RedisMock from 'ioredis-mock';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { createServer } from '../src/server.js';

const SECRET = 's3cret';
const tok = (id, role) => jwt.sign({ id, role }, SECRET);
const orders = { o1: { userId: 'c1' } };

async function start(extra = {}) {
  const redis = new RedisMock();
  const subRedis = redis.duplicate();
  const gw = createServer({
    redis,
    subRedis,
    jwtSecret: SECRET,
    allowedOrigins: ['http://localhost:8080'],
    orderClient: async (id) => orders[id] ?? null,
    ...extra,
  });
  await new Promise((r) => gw.server.listen(0, r));
  const port = gw.server.address().port;
  const connect = (query, token, opts = {}) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws${query}`,
      token ? ['bearer', token] : ['bearer'],
      opts,
    );
    ws.msgs = [];
    ws.on('message', (d) => ws.msgs.push(JSON.parse(d)));
    ws.closed = new Promise((r) => ws.on('close', (code) => r(code)));
    ws.opened = new Promise((r, j) => {
      ws.on('open', r);
      ws.on('error', j);
    });
    return ws;
  };
  const pub = (ch, msg) => redis.publish(ch, JSON.stringify({ ...msg, ts: 1 }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  return { gw, port, connect, pub, wait, close: () => gw.close() };
}

test('no token -> 4401; bad token -> 4401', async () => {
  const s = await start();
  assert.equal(await s.connect('?city=danang', '').closed, 4401);
  assert.equal(await s.connect('?city=danang', 'garbage').closed, 4401);
  await s.close();
});

test('driver asking for a city channel is 4403', async () => {
  const s = await start();
  assert.equal(await s.connect('?city=danang', tok('d1', 'driver')).closed, 4403);
  await s.close();
});

test('customer asking for a city channel is 4403 (wrong role), not 4400', async () => {
  const s = await start();
  assert.equal(await s.connect('?city=danang', tok('c1', 'customer')).closed, 4403);
  await s.close();
});

test('customer: wrong order 4403, own order receives', async () => {
  const s = await start();
  assert.equal(await s.connect('?orderId=o1', tok('c2', 'customer')).closed, 4403);
  assert.equal(await s.connect('?orderId=nope', tok('c1', 'customer')).closed, 4403);
  const ws = s.connect('?orderId=o1', tok('c1', 'customer'));
  await ws.opened;
  assert.equal(ws.protocol, 'bearer');
  await s.wait(50);
  await s.pub('gf:rt:order:o1', { type: 'OrderStatusChanged', to: 'ASSIGNED' });
  await s.pub('gf:rt:order:o2', { type: 'OrderStatusChanged', to: 'X' });
  await s.wait(100);
  assert.deepEqual(
    ws.msgs.map((m) => m.to),
    ['ASSIGNED'],
  );
  ws.close();
  await s.close();
});

test('admin city isolation; driver own channel only', async () => {
  const s = await start();
  const a = s.connect('?city=danang', tok('a1', 'admin'));
  const d = s.connect('', tok('d1', 'driver'));
  await Promise.all([a.opened, d.opened]);
  await s.wait(50);
  await s.pub('gf:rt:city:danang', { type: 'SurgeUpdated', cityId: 'danang' });
  await s.pub('gf:rt:city:hue', { type: 'SurgeUpdated', cityId: 'hue' });
  await s.pub('gf:rt:driver:d1', { type: 'DispatchOffer', orderId: 'x' });
  await s.pub('gf:rt:driver:d2', { type: 'DispatchOffer', orderId: 'y' });
  await s.wait(100);
  assert.deepEqual(
    a.msgs.filter((m) => m.type === 'SurgeUpdated').map((m) => m.cityId),
    ['danang'],
  );
  assert.deepEqual(
    d.msgs.map((m) => m.orderId),
    ['x'],
  );
  a.close();
  d.close();
  await s.close();
});

test('origin allow-list; no Origin passes', async () => {
  const s = await start();
  const bad = s.connect('?city=danang', tok('a1', 'admin'), { origin: 'http://evil.example' });
  await assert.rejects(bad.opened);
  const good = s.connect('?city=danang', tok('a1', 'admin'), { origin: 'http://localhost:8080' });
  await good.opened;
  const bot = s.connect('?city=danang', tok('a1', 'admin'));
  await bot.opened;
  good.close();
  bot.close();
  await s.close();
});

test('admin location updates are batched; DispatcherStatus pushed', async () => {
  const s = await start({ batchMs: 100, statusMs: 50 });
  const a = s.connect('?city=danang', tok('a1', 'admin'));
  await a.opened;
  await s.wait(50);
  for (let i = 0; i < 20; i++)
    await s.pub('gf:rt:city:danang', { type: 'LocationUpdated', driverId: `d${i}` });
  await s.wait(350);
  const batches = a.msgs.filter((m) => m.type === 'batch');
  assert.ok(batches.length >= 1 && batches.length <= 4, `batches=${batches.length}`);
  assert.equal(batches.flatMap((b) => b.items).length, 20);
  assert.ok(!a.msgs.some((m) => m.type === 'LocationUpdated'));
  assert.ok(
    a.msgs.some((m) => m.type === 'DispatcherStatus' && m.instances['dispatch-1'] === false),
  );
  a.close();
  await s.close();
});

test('server pings; metrics exposed', async () => {
  const s = await start({ pingMs: 40 });
  const a = s.connect('?city=danang', tok('a1', 'admin'));
  await a.opened;
  const pinged = new Promise((r) => a.on('ping', r));
  await pinged;
  const m = await (await fetch(`http://127.0.0.1:${s.port}/metrics`)).text();
  assert.match(m, /ws_clients\{role="admin"\} 1/);
  assert.match(m, /ws_messages_total \d+/);
  a.close();
  await s.close();
});
