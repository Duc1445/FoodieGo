import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0 } from './helpers.js';
import { keys } from '@foodiego/realtime';

test('enqueue is idempotent', async () => {
  const e = await makeEnv();
  assert.equal(await e.queue.enqueue('o1', e.job(), T0), 1);
  assert.equal(await e.queue.enqueue('o1', e.job('o1', { cityId: 'hue' }), T0), 0);
  assert.equal(await e.redis.zcard(keys.dispatchPending), 1);
  assert.equal((await e.queue.getJob('o1')).cityId, 'danang');
});

test('claim leases until now+2000; a second claimer gets nothing; reclaim returns it', async () => {
  const e = await makeEnv();
  await e.queue.enqueue('o1', e.job(), T0);
  assert.deepEqual(await e.queue.claim('dispatch-1', T0, 6), ['o1']);
  assert.equal(Number(await e.redis.zscore(keys.dispatchLeases, 'o1')), T0 + 2000);
  assert.equal((await e.queue.getJob('o1')).leaseOwner, 'dispatch-1');
  assert.deepEqual(await e.queue.claim('dispatch-2', T0, 6), []);
  assert.equal(await e.queue.reclaimExpired(T0 + 1999), 0);
  assert.equal(await e.queue.reclaimExpired(T0 + 2500), 1);
  assert.equal(await e.redis.zcard(keys.dispatchLeases), 0);
  assert.deepEqual(await e.queue.claim('dispatch-2', T0 + 2500, 6), ['o1']);
  assert.equal((await e.queue.getJob('o1')).leaseOwner, 'dispatch-2');
});

test('job not yet due is not claimed; park reschedules', async () => {
  const e = await makeEnv();
  await e.queue.enqueue('o1', e.job(), T0 + 5000);
  assert.deepEqual(await e.queue.claim('dispatch-1', T0, 6), []);
  assert.deepEqual(await e.queue.claim('dispatch-1', T0 + 5000, 6), ['o1']);
  await e.queue.park('o1', T0 + 7000);
  assert.deepEqual(await e.queue.claim('dispatch-1', T0 + 6000, 6), []);
  assert.deepEqual(await e.queue.claim('dispatch-1', T0 + 7000, 6), ['o1']);
});
