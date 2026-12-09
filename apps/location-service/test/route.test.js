import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

test('GET /route returns a polyline', async () => {
  const s = await setup();
  const r = await s.call('GET', '/api/v1/location/route?from=16.0611,108.2272&to=16.0680,108.2240');
  assert.equal(r.status, 200);
  assert.ok(r.body.polyline.length >= 2);
  assert.ok(r.body.distanceM > 0);
  assert.equal((await s.call('GET', '/api/v1/location/route?from=x&to=y')).status, 400);
  s.close();
});
