import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0 } from './helpers.js';
import { keys } from '@foodiego/realtime';

test('computeSurge: counts searching jobs and available drivers, publishes even at 1.00', async () => {
  const e = await makeEnv();
  await e.addDriver('d1');
  await e.addDriver('d2');
  await e.addDriver('busy', { status: 'BUSY' });
  await e.addDriver('stale', { ts: T0 - 60_000 });
  let r = await e.surge.computeSurge('danang', T0);
  assert.deepEqual(r, { multiplier: 1, searching: 0, available: 2 });
  assert.equal(await e.redis.get(keys.surge('danang')), '1.00');
  assert.deepEqual(e.published.at(-1), {
    channel: 'gf:rt:city:danang',
    type: 'SurgeUpdated',
    cityId: 'danang',
    multiplier: 1,
    searching: 0,
    available: 2,
  });
  for (let i = 0; i < 6; i++) await e.queue.enqueue(`o${i}`, e.job(`o${i}`), T0);
  await e.queue.enqueue('hue-order', e.job('hue-order', { cityId: 'hue' }), T0);
  await e.queue.claim('dispatch-1', T0, 2); // leased jobs still count
  r = await e.surge.computeSurge('danang', T0);
  assert.equal(r.searching, 6);
  assert.equal(r.multiplier, 1.75); // ratio 3 -> 1 + (3-1.5)*0.5
  assert.equal(await e.redis.get(keys.surge('danang')), '1.75');
  assert.equal(e.metrics.value('dispatch_queue_depth', { city: 'danang' }), 6);
  // back to normal: still published
  for (let i = 0; i < 6; i++) await e.queue.remove(`o${i}`);
  await e.surge.computeSurge('danang', T0);
  assert.equal(e.published.at(-1).multiplier, 1);
  assert.equal(await e.redis.get(keys.surge('danang')), '1.00');
});
