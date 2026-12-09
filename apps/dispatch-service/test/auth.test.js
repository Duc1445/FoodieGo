import test from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

test('demo auth: no token 401, driver 403, admin ok', async () => {
  const s = await start();
  assert.equal((await s.call('POST', '/api/v1/admin/live/demo/peak', null, {})).status, 401);
  assert.equal(
    (await s.call('POST', '/api/v1/admin/live/demo/peak', 'driver', { city: 'danang' })).status,
    403,
  );
  assert.equal(
    (await s.call('POST', '/api/v1/admin/live/demo/peak', 'customer', { city: 'danang' })).status,
    403,
  );
  assert.equal(
    (await s.call('POST', '/api/v1/admin/live/demo/peak', 'admin', { city: 'danang' })).status,
    202,
  );
  s.close();
});

test('driver endpoints reject customers/admins; admin endpoints reject drivers', async () => {
  const s = await start();
  for (const [m, p] of [
    ['GET', '/api/v1/dispatch/offers/current'],
    ['POST', '/api/v1/dispatch/offers/o1/accept'],
    ['POST', '/api/v1/dispatch/orders/o1/release'],
  ])
    assert.equal((await s.call(m, p, 'customer')).status, 403, p);
  assert.equal((await s.call('GET', '/api/v1/admin/live/snapshot', 'driver')).status, 403);
  assert.equal((await s.call('GET', '/api/v1/admin/live/cities', 'driver')).status, 403);
  assert.equal((await s.call('GET', '/api/v1/admin/live/snapshot')).status, 401);
  s.close();
});

test('accept uses driverId from the JWT, never the body', async () => {
  const s = await start();
  await s.e.addDriver('d1', { ts: Date.now() });
  await s.e.queue.enqueue('o1', s.e.job('o1', { startedAtMs: Date.now() }), Date.now());
  await s.e.worker.tick(Date.now());
  const wrong = await s.call('POST', '/api/v1/dispatch/offers/o1/accept', 'driver', {
    driverId: 'd1',
  }); // jwt id is u1
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).code, 'NOT_YOUR_OFFER');
  s.close();
});
