import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('third ping in one second is 429; next second ok', async () => {
  const s = await setup(1_700_000_000_000);
  const p = { lat: 16.06, lng: 108.22 };
  assert.equal((await s.call('POST', '/api/v1/location/ping', p)).status, 202);
  assert.equal((await s.call('POST', '/api/v1/location/ping', p)).status, 202);
  const r = await s.call('POST', '/api/v1/location/ping', p);
  assert.equal(r.status, 429);
  assert.equal(r.body.code, 'RATE_LIMITED');
  s.clock.t += 1000;
  assert.equal((await s.call('POST', '/api/v1/location/ping', p)).status, 202);
  s.close();
});

test('batch of 201 is 400, 200 is fine', async () => {
  const s = await setup();
  const mk = (n) =>
    Array.from({ length: n }, (_, i) => ({
      lat: 16.06,
      lng: 108.22,
      recordedAtMs: s.clock.t - 1000 * (n - i),
    }));
  assert.equal((await s.call('POST', '/api/v1/location/ping', { pings: mk(201) })).status, 400);
  s.clock.t += 1000;
  assert.equal((await s.call('POST', '/api/v1/location/ping', { pings: mk(200) })).status, 202);
  s.close();
});
