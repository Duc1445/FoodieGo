import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const P = { lat: 16.06, lng: 108.22 };

test('valid ping GEOADDs and HSETs; body status/driverId ignored', async () => {
  const s = await setup();
  const r = await s.call('POST', '/api/v1/location/ping', {
    ...P,
    recordedAtMs: s.clock.t,
    status: 'BUSY',
    driverId: 'evil',
  });
  assert.deepEqual(r.body, { accepted: 1, dropped: 0 });
  assert.equal(r.status, 202);
  assert.deepEqual(s.geoCalls, [['gf:geo:danang', 108.22, 16.06, 'd1']]);
  const h = await s.redis.hgetall('gf:drv:d1');
  assert.equal(h.lat, '16.06');
  assert.equal(h.cityId, 'danang');
  assert.equal(h.ts, String(s.clock.t));
  assert.equal(h.status, undefined); // never written from client
  assert.equal(await s.redis.exists('gf:drv:evil'), 0);
  s.close();
});

test('stale ping does not move position; trail-only when on a trip', async () => {
  const s = await setup();
  await s.redis.hset('gf:drv:d1', { orderId: 'o1', status: 'BUSY' });
  await s.call('POST', '/api/v1/location/ping', { ...P, recordedAtMs: s.clock.t });
  const r = await s.call('POST', '/api/v1/location/ping', {
    lat: 16.061,
    lng: 108.221,
    recordedAtMs: s.clock.t - 60000,
  });
  assert.deepEqual(r.body, { accepted: 1, dropped: 0 });
  assert.equal((await s.redis.hgetall('gf:drv:d1')).lat, '16.06');
  assert.equal(s.queries.length, 2); // newest + old (60 s apart)
  s.close();
});

test('teleport (1 km in 3 s) is dropped', async () => {
  const s = await setup();
  await s.call('POST', '/api/v1/location/ping', { ...P, recordedAtMs: s.clock.t });
  s.clock.t += 1100; // new rate-limit second
  const r = await s.call('POST', '/api/v1/location/ping', {
    lat: 16.069,
    lng: 108.22,
    recordedAtMs: s.clock.t + 2000,
  });
  assert.deepEqual(r.body, { accepted: 0, dropped: 1 });
  assert.equal((await s.redis.hgetall('gf:drv:d1')).lat, '16.06');
  s.close();
});

test('outside bbox and disabled city (Hue) dropped', async () => {
  const s = await setup();
  const r = await s.call('POST', '/api/v1/location/ping', {
    pings: [
      { lat: 10, lng: 106, recordedAtMs: s.clock.t },
      { lat: 16.46, lng: 107.59, recordedAtMs: s.clock.t },
    ],
  });
  assert.deepEqual(r.body, { accepted: 0, dropped: 2 });
  s.close();
});

test('driver on an order publishes DriverLocation to order channel', async () => {
  const s = await setup();
  await s.redis.hset('gf:drv:d1', { orderId: 'o9', status: 'BUSY' });
  await s.call('POST', '/api/v1/location/ping', { ...P, recordedAtMs: s.clock.t });
  const m = s.published.find(([c]) => c === 'gf:rt:order:o9');
  assert.equal(m[1].type, 'DriverLocation');
  assert.equal(m[1].driverId, 'd1');
  assert.ok(
    s.published.find(
      ([c, v]) => c === 'gf:rt:city:danang' && v.type === 'LocationUpdated' && v.status === 'BUSY',
    ),
  );
  s.close();
});

test('online/offline toggles status only without an order; customer is 403', async () => {
  const s = await setup();
  assert.equal((await s.call('POST', '/api/v1/location/online')).body.status, 'AVAILABLE');
  assert.equal(await s.redis.hget('gf:drv:d1', 'online'), '1');
  assert.equal((await s.call('POST', '/api/v1/location/offline')).body.status, 'OFFLINE');
  await s.redis.hset('gf:drv:d1', { orderId: 'o1', status: 'BUSY' });
  assert.equal((await s.call('POST', '/api/v1/location/offline')).body.status, 'BUSY');
  assert.equal(
    (
      await s.call(
        'POST',
        '/api/v1/location/ping',
        P,
        (await import('./helpers.js')).tok('c1', 'customer'),
      )
    ).status,
    403,
  );
  s.close();
});

test('coming back online clears the speed baseline so the first ping elsewhere is accepted', async () => {
  const s = await setup();
  try {
    await s.call('POST', '/api/v1/location/online');
    await s.call('POST', '/api/v1/location/ping', { ...P, recordedAtMs: s.clock.t });
    const far = { lat: P.lat + 0.02, lng: P.lng }; // ~2 km away
    s.clock.t += 5000;
    await s.call('POST', '/api/v1/location/ping', { ...far, recordedAtMs: s.clock.t });
    assert.equal(
      Number(await s.redis.hget('gf:drv:d1', 'lat')),
      P.lat,
      'teleport while online is dropped',
    );
    await s.call('POST', '/api/v1/location/offline');
    await s.call('POST', '/api/v1/location/online');
    s.clock.t += 1000;
    await s.call('POST', '/api/v1/location/ping', { ...far, recordedAtMs: s.clock.t });
    assert.equal(Number(await s.redis.hget('gf:drv:d1', 'lat')), far.lat);
  } finally {
    s.close();
  }
});
