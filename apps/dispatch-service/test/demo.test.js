import test from 'node:test';
import assert from 'node:assert/strict';
import Redis from 'ioredis-mock';
import { start } from './helpers.js';
import { createDemo } from '../src/demo.js';

test('demo endpoints: 404 when DEMO_MODE off', async () => {
  const s = await start({ demoMode: false });
  assert.equal(
    (await s.call('POST', '/api/v1/admin/live/demo/peak', 'admin', { city: 'danang' })).status,
    404,
  );
  s.close();
});

test('kill-dispatcher: own instance calls exitFn(137); the other one is told via gf:ctl:dispatch', async () => {
  const exits = [];
  const a = await start({ instance: 'dispatch-1', exitFn: (c) => exits.push(['1', c]) });
  const e = a.e;
  const b = createDemo({
    redis: e.redis,
    cities: e.cities,
    instance: 'dispatch-2',
    exitFn: (c) => exits.push(['2', c]),
    killDelayMs: 5,
  });
  const sub = new Redis();
  b.listen(sub);
  const r = await a.call('POST', '/api/v1/admin/live/demo/kill-dispatcher', 'admin', {
    instance: 'dispatch-2',
  });
  assert.equal(r.status, 202);
  await new Promise((r2) => setTimeout(r2, 60));
  assert.deepEqual(exits, [['2', 137]]);
  await a.call('POST', '/api/v1/admin/live/demo/kill-dispatcher', 'admin', {
    instance: 'dispatch-1',
  });
  await new Promise((r2) => setTimeout(r2, 60));
  assert.deepEqual(exits, [
    ['2', 137],
    ['1', 137],
  ]);
  assert.equal(
    (await a.call('POST', '/api/v1/admin/live/demo/kill-dispatcher', 'admin', { instance: 'x' }))
      .status,
    400,
  );
  sub.disconnect();
  a.close();
});

test('city toggles via cities.setEnabled; peak/bots/dead-zone/burst publish to gf:ctl:bots', async () => {
  const s = await start();
  const sub = new Redis();
  const got = [];
  await sub.subscribe('gf:ctl:bots');
  sub.on('message', (_c, m) => got.push(JSON.parse(m)));
  await s.call('POST', '/api/v1/admin/live/demo/city', 'admin', { id: 'danang', enabled: true });
  assert.deepEqual(s.e.cities.calls, [['danang', true]]);
  assert.equal(
    (await s.call('POST', '/api/v1/admin/live/demo/city', 'admin', { id: 'nope', enabled: true }))
      .status,
    400,
  );
  await s.call('POST', '/api/v1/admin/live/demo/peak', 'admin', { city: 'danang' });
  await s.call('POST', '/api/v1/admin/live/demo/peak-end', 'admin', { city: 'danang' });
  await s.call('POST', '/api/v1/admin/live/demo/bots', 'admin', { city: 'danang', count: 0 });
  await s.call('POST', '/api/v1/admin/live/demo/dead-zone', 'admin', {
    city: 'danang',
    count: 5,
    seconds: 30,
  });
  await s.call('POST', '/api/v1/admin/live/demo/burst', 'admin', { city: 'danang', count: 10 });
  await new Promise((r) => setTimeout(r, 50));
  const strip = ({ ts, ...m }) => m;
  assert.deepEqual(got.map(strip), [
    { cmd: 'peak', city: 'danang', fraction: 0.8, orders: 150 },
    { cmd: 'peak-end', city: 'danang' },
    { cmd: 'set-count', city: 'danang', count: 0 },
    { cmd: 'dead-zone', city: 'danang', count: 5, seconds: 30 },
    { cmd: 'burst', city: 'danang', count: 10 },
  ]);
  sub.disconnect();
  s.close();
});

test('snapshot has only minimal fields (no user data) and heartbeat status', async () => {
  const s = await start();
  const { e } = s;
  const now = Date.now();
  await e.addDriver('d1', { ts: now, userId: 'secret-user', name: 'Nguyen', phone: '0900' });
  await e.addDriver('d2', { status: 'BUSY', orderId: 'o9', ts: now - 20_000 });
  await e.queue.enqueue(
    'o1',
    { ...e.job('o1'), userId: 'cust-1', customerName: 'Tran', phone: '0911' },
    now,
  );
  await e.redis.set('gf:dispatch:hb:dispatch-1', '1', 'PX', 3000);
  const r = await (await s.call('GET', '/api/v1/admin/live/snapshot?city=danang', 'admin')).json();
  assert.deepEqual(Object.keys(r).sort(), [
    'cityId',
    'dispatchers',
    'drivers',
    'searching',
    'stuck',
    'surge',
  ]);
  assert.deepEqual(Object.keys(r.drivers[0]).sort(), ['id', 'lat', 'lng', 'lost', 'status']);
  assert.deepEqual(Object.keys(r.searching[0]).sort(), ['lat', 'lng', 'orderId', 'serviceType']);
  assert.equal(r.drivers.find((d) => d.id === 'd2').lost, true);
  assert.deepEqual(r.dispatchers, { 'dispatch-1': true, 'dispatch-2': false });
  assert.doesNotMatch(JSON.stringify(r), /secret-user|Nguyen|0900|cust-1|Tran|0911/);
  s.close();
});

test('/health and /metrics', async () => {
  const s = await start({ instance: 'dispatch-2' });
  assert.deepEqual(await (await s.call('GET', '/health')).json(), { instance: 'dispatch-2' });
  const m = await (await s.call('GET', '/metrics')).text();
  for (const n of [
    'offers_total{result="sent"}',
    'offers_total{result="expired"}',
    'dispatch_reclaims_total',
  ])
    assert.ok(m.includes(n), n);
  s.close();
});
