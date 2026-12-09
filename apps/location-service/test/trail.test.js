import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { purgeOldTrail } from '../src/trail.js';
import { isPresent } from '../src/presence.js';

test('trail: at most one point per 15 s while on a trip; none without order', async () => {
  const s = await setup();
  const ping = async (dx, dt) => {
    s.clock.t += 1000;
    return s.call('POST', '/api/v1/location/ping', {
      lat: 16.06 + dx,
      lng: 108.22,
      recordedAtMs: s.clock.t + dt,
    });
  };
  await ping(0, 0);
  assert.equal(s.queries.length, 0);
  await s.redis.hset('gf:drv:d1', { orderId: 'o1', status: 'BUSY' });
  for (let i = 0; i < 6; i++) await ping(i * 0.00003, 0); // ~6 s of movement
  assert.equal(s.queries.length, 1);
  s.clock.t += 14000;
  await ping(0.0002, 0);
  assert.equal(s.queries.length, 2);
  assert.equal(s.queries[0][1][1], 'o1');
  s.close();
});

test('purgeOldTrail deletes > 30 days', async () => {
  const qs = [];
  await purgeOldTrail({ query: async (q) => qs.push(q) });
  assert.match(qs[0], /DELETE FROM driver_trail WHERE recorded_at < now\(\) - interval '30 days'/);
});

test('isPresent within 30 s', () => {
  assert.ok(isPresent({ ts: '1000' }, 31000));
  assert.ok(!isPresent({ ts: '1000' }, 31001));
  assert.ok(!isPresent({}, 1));
});
