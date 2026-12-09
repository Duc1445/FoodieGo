import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0 } from './helpers.js';
import { keys } from '@foodiego/realtime';

async function withOffer(e, orderId = 'o1', driverId = 'd1') {
  await e.addDriver(driverId);
  await e.queue.enqueue(orderId, e.job(orderId), T0);
  await e.worker.tick(T0);
  assert.ok(await e.offers.hasOffer(orderId));
}

test('createOffer: INCR token, gf:offer written, DispatchOffer with expiresAtMs=now+15000', async () => {
  const e = await makeEnv();
  await withOffer(e);
  const off = await e.redis.hgetall(keys.offer('o1'));
  assert.equal(off.driverId, 'd1');
  assert.equal(Number(off.expiresAtMs), T0 + 15000);
  assert.equal(Number(off.token), 1);
  const m = e.published.find((x) => x.type === 'DispatchOffer');
  assert.equal(m.channel, keys.drv('d1').replace('gf:drv:', 'gf:rt:driver:'));
  assert.equal(m.expiresAtMs, T0 + 15000);
  assert.equal(m.cashToCollectVnd, 20000);
  assert.equal((await e.offers.currentOffer('d1', T0)).orderId, 'o1');
  assert.equal(e.metrics.value('offers_total', { result: 'sent' }), 1);
});

test('accept: assigns with fencing token, driver BUSY, offer+job gone', async () => {
  const e = await makeEnv();
  await withOffer(e);
  assert.deepEqual(await e.offers.accept('o1', 'd1', T0 + 1000), {
    orderId: 'o1',
    status: 'ASSIGNED',
  });
  assert.deepEqual(e.calls[0], ['assign', 'o1', { driverId: 'd1', fencingToken: 1 }]);
  const d = await e.redis.hgetall(keys.drv('d1'));
  assert.equal(d.status, 'BUSY');
  assert.equal(d.orderId, 'o1');
  assert.equal(await e.offers.hasOffer('o1'), false);
  assert.equal(await e.queue.exists('o1'), false);
  assert.equal(await e.redis.get(keys.lockDrv('d1')), null);
});

test('accept errors: other driver 403, expired 410, none 404; wrong driver does not consume the offer', async () => {
  const e = await makeEnv();
  await withOffer(e);
  await assert.rejects(e.offers.accept('o1', 'd2', T0 + 1), {
    status: 403,
    code: 'NOT_YOUR_OFFER',
  });
  await assert.rejects(e.offers.accept('o1', 'd1', T0 + 15000), {
    status: 410,
    code: 'OFFER_EXPIRED',
  });
  await assert.rejects(e.offers.accept('nope', 'd1', T0), { status: 404, code: 'OFFER_NOT_FOUND' });
  assert.ok(await e.offers.hasOffer('o1'));
});

test('assign 409: driver unlocked and freed, OfferRevoked, 409', async () => {
  const e = await makeEnv({
    orderOverrides: {
      assign: async () => {
        throw Object.assign(new Error('x'), { status: 409, code: 'STALE_FENCING_TOKEN' });
      },
    },
  });
  await withOffer(e);
  await assert.rejects(e.offers.accept('o1', 'd1', T0 + 1), {
    status: 409,
    code: 'STALE_FENCING_TOKEN',
  });
  const d = await e.redis.hgetall(keys.drv('d1'));
  assert.equal(d.status, 'AVAILABLE');
  assert.equal(d.orderId, undefined);
  assert.equal(await e.redis.get(keys.lockDrv('d1')), null);
  assert.ok(e.published.some((m) => m.type === 'OfferRevoked' && m.orderId === 'o1'));
});

test('decline: driver goes to declined, lock released, job due now', async () => {
  const e = await makeEnv();
  await withOffer(e);
  await e.offers.decline('o1', 'd1', T0 + 500);
  assert.deepEqual((await e.queue.getJob('o1')).declined, ['d1']);
  assert.equal(await e.redis.get(keys.lockDrv('d1')), null);
  assert.equal(Number(await e.redis.zscore(keys.dispatchPending, 'o1')), T0 + 500);
  assert.equal(await e.offers.hasOffer('o1'), false);
  assert.equal(e.metrics.value('offers_total', { result: 'declined' }), 1);
  // the same driver is not offered the order again
  await e.worker.tick(T0 + 600);
  assert.equal(await e.offers.hasOffer('o1'), false);
});

test('expire after 15 s: declined + requeued + OfferRevoked; accept afterwards is 410', async () => {
  const e = await makeEnv();
  await withOffer(e);
  assert.equal(await e.offers.expireOffers(T0 + 14_999), 0);
  assert.equal(await e.offers.expireOffers(T0 + 15_000), 1);
  assert.deepEqual((await e.queue.getJob('o1')).declined, ['d1']);
  assert.equal(await e.redis.get(keys.lockDrv('d1')), null);
  assert.ok(e.published.some((m) => m.type === 'OfferRevoked' && m.reason === 'EXPIRED'));
  assert.equal(e.metrics.value('offers_total', { result: 'expired' }), 1);
  await assert.rejects(e.offers.accept('o1', 'd1', T0 + 15_001), { status: 410 });
});

test('RACE accept vs expire on the same offer: exactly one wins, never both', async () => {
  for (let i = 0; i < 25; i++) {
    const e = await makeEnv();
    await withOffer(e);
    const t = T0 + 15_000; // boundary: accept says expired, expire says expired; both look at same instant
    const results = await Promise.allSettled([
      e.offers.accept('o1', 'd1', t - 1),
      e.offers.expireOffers(t + 1),
    ]);
    const accepted = results[0].status === 'fulfilled';
    const expired = results[1].value === 1;
    assert.notEqual(accepted, expired, `iteration ${i}: accepted=${accepted} expired=${expired}`);
    const d = await e.redis.hgetall(keys.drv('d1'));
    if (accepted) {
      assert.equal(d.status, 'BUSY');
      assert.equal(e.calls.filter((c) => c[0] === 'assign').length, 1);
    } else {
      assert.equal(d.status, 'AVAILABLE');
      assert.equal(e.calls.length, 0);
      assert.equal(results[0].reason.status, 410);
    }
  }
});

test('RACE two drivers accept / two accepts of one offer: one assign only', async () => {
  const e = await makeEnv();
  await withOffer(e);
  const r = await Promise.allSettled([
    e.offers.accept('o1', 'd1', T0 + 1),
    e.offers.accept('o1', 'd1', T0 + 1),
    e.offers.accept('o1', 'd2', T0 + 1),
  ]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(e.calls.filter((c) => c[0] === 'assign').length, 1);
});

test('two dispatchers working one order: only one offer, one driver locked', async () => {
  const e = await makeEnv();
  await e.addDriver('d1');
  await e.addDriver('d2', { dLat: 0.001 });
  await e.queue.enqueue('o1', e.job('o1'), T0);
  const j = await e.queue.getJob('o1');
  const [a, b] = await Promise.all([e.matcher.match(j, T0), e.matcher.match(j, T0)]);
  const ra = await Promise.all([e.offers.createOffer(j, a, T0), e.offers.createOffer(j, b, T0)]);
  assert.equal(ra.filter(Boolean).length, 1);
  const locks = (await e.redis.keys('gf:lock:drv:*')).length;
  assert.equal(locks, 1);
});

test('no driver for 120 s: order.fail NO_DRIVER and job removed', async () => {
  const e = await makeEnv();
  await e.queue.enqueue('o1', e.job('o1'), T0);
  await e.worker.tick(T0 + 120_000);
  assert.equal(e.calls[0][0], 'fail');
  assert.equal(e.calls[0][2].reason, 'NO_DRIVER');
  assert.equal(typeof e.calls[0][2].fencingToken, 'number');
  assert.equal(await e.queue.exists('o1'), false);
});

test('release: ASSIGNED order requeued, driver freed and excluded; others get 403', async () => {
  const e = await makeEnv();
  await withOffer(e);
  await e.offers.accept('o1', 'd1', T0 + 1);
  await assert.rejects(e.offers.release('o1', 'd2'), { status: 403 });
  await e.offers.release('o1', 'd1', T0 + 5000);
  assert.equal(e.calls.at(-1)[0], 'requeue');
  assert.equal(await e.redis.hget(keys.drv('d1'), 'status'), 'AVAILABLE');
  assert.deepEqual((await e.queue.getJob('o1')).declined, ['d1']);
  assert.equal(Number(await e.redis.zscore(keys.dispatchPending, 'o1')), T0 + 5000);
});

test('revokeOffer (order cancelled mid-offer) frees the driver', async () => {
  const e = await makeEnv();
  await withOffer(e);
  await e.intake.onOrderEvent({ orderId: 'o1', toState: 'CANCELLED', driverId: undefined }, T0 + 1);
  assert.equal(await e.offers.hasOffer('o1'), false);
  assert.equal(await e.queue.exists('o1'), false);
  assert.equal(await e.redis.get(keys.lockDrv('d1')), null);
});
