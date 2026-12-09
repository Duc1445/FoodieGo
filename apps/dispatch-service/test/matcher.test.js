import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0 } from './helpers.js';
import { radiusFor } from '../src/matcher.js';
import { keys } from '@foodiego/realtime';

test('radiusFor expands 2/5/8 km every 40 s', () => {
  for (const [s, r] of [
    [0, 2],
    [39, 2],
    [40, 5],
    [79, 5],
    [80, 8],
    [119, 8],
  ])
    assert.equal(radiusFor(T0, T0 + s * 1000), r, `${s}s`);
});

test('picks nearest AVAILABLE present same-city driver, skips declined/busy/stale/offline/other city', async () => {
  const e = await makeEnv();
  await e.addDriver('busy', { status: 'BUSY' });
  await e.addDriver('stale', { ts: T0 - 31_000 });
  await e.addDriver('off', { online: '0' });
  await e.addDriver('hue', { cityId: 'hue' });
  await e.addDriver('declined');
  await e.addDriver('far', { dLat: 0.015 }); // ~1.7 km
  await e.addDriver('near', { dLat: 0.001 });
  const j = e.job('o1', { declined: ['declined'] });
  assert.equal(await e.matcher.match(j, T0), 'near');
  assert.equal(await e.redis.get(keys.lockDrv('near')), 'o1');
});

test('driver locked by another order is skipped; radius grows with time', async () => {
  const e = await makeEnv();
  await e.addDriver('a', { dLat: 0.001 });
  await e.addDriver('b', { dLat: 0.03, ts: T0 + 40_000 }); // ~3.3 km: only in 5 km ring
  await e.redis.set(keys.lockDrv('a'), 'other', 'PX', 20000);
  assert.equal(await e.matcher.match(e.job('o1'), T0), null);
  assert.equal(await e.matcher.match(e.job('o1'), T0 + 40_000), 'b');
});

test('matcher releases the lock when status flipped to BUSY meanwhile', async () => {
  const e = await makeEnv();
  await e.addDriver('a');
  const orig = e.redis.hgetall.bind(e.redis);
  e.redis.hgetall = async (k) => {
    const r = await orig(k);
    if (k === keys.drv('a')) await e.redis.hset(k, 'status', 'BUSY');
    return r;
  };
  assert.equal(await e.matcher.match(e.job('o1'), T0), null);
  assert.equal(await e.redis.get(keys.lockDrv('a')), null);
});

test('worker: offers to a driver, parks when nobody, fails after 120 s', async () => {
  const e = await makeEnv();
  await e.queue.enqueue('o1', e.job(), T0);
  await e.worker.tick(T0);
  assert.equal(await e.offers.hasOffer('o1'), false);
  assert.ok(Number(await e.redis.zscore(keys.dispatchPending, 'o1')) >= T0 + 2000);
  await e.addDriver('d1', { ts: T0 + 3000 });
  await e.worker.tick(T0 + 3000);
  assert.equal(await e.offers.hasOffer('o1'), true);
  assert.equal(e.published.at(-1).type, 'DispatchOffer');
  // second order never gets an offer while nobody is free, then times out
  await e.queue.enqueue('o2', e.job('o2'), T0);
  await e.worker.tick(T0 + 121_000);
  assert.deepEqual(e.calls.find((c) => c[0] === 'fail').slice(0, 2), ['fail', 'o2']);
  assert.equal(e.calls.find((c) => c[0] === 'fail')[2].reason, 'NO_DRIVER');
  assert.equal(await e.queue.exists('o2'), false);
});

test('worker: a job without a city is failed (fenced) instead of silently dropped', async () => {
  const e = await makeEnv();
  await e.queue.enqueue('legacy', e.job('legacy', { cityId: null }), T0);
  await e.worker.tick(T0);
  const fail = e.calls.find((c) => c[0] === 'fail');
  assert.equal(fail[1], 'legacy');
  assert.equal(fail[2].reason, 'NO_CITY');
  assert.ok(fail[2].fencingToken);
  assert.equal(await e.queue.exists('legacy'), false);
});
