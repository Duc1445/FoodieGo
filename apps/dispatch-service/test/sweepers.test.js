import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, T0 } from './helpers.js';
import { keys } from '@foodiego/realtime';

const busy = (e, id, orderId, extra) =>
  e.addDriver(id, { status: 'BUSY', orderId, phase: 'ASSIGNED', phaseAtMs: T0, ...extra });

test('lost >10 s publishes DriverConnectionLost once; ping back clears it', async () => {
  const e = await makeEnv();
  await busy(e, 'd1', 'o1', { ts: T0 });
  await e.sweepers.sweepDrivers(T0 + 5_000);
  assert.equal(e.published.length, 0);
  await e.sweepers.sweepDrivers(T0 + 11_000);
  await e.sweepers.sweepDrivers(T0 + 16_000);
  const lost = e.published.filter((m) => m.type === 'DriverConnectionLost');
  assert.equal(lost.length, 1);
  assert.equal(lost[0].channel, 'gf:rt:city:danang');
  assert.equal(lost[0].orderId, 'o1');
  assert.equal(e.calls.length, 0);
});

test('ASSIGNED + lost >120 s -> requeue and driver freed; PICKED_UP keeps the trip', async () => {
  const e = await makeEnv();
  await busy(e, 'd1', 'o1');
  await busy(e, 'd2', 'o2', { phase: 'PICKED_UP' });
  await e.sweepers.sweepDrivers(T0 + 121_000);
  assert.deepEqual(
    e.calls.filter((c) => c[0] === 'requeue').map((c) => c[1]),
    ['o1'],
  );
  assert.equal(await e.redis.hget(keys.drv('d1'), 'status'), 'AVAILABLE');
  assert.equal(await e.redis.hget(keys.drv('d2'), 'status'), 'BUSY');
  assert.ok(await e.queue.exists('o1'));
  assert.ok(
    e.published.some((m) => m.channel === 'gf:rt:order:o2' && m.type === 'DriverConnectionLost'),
  );
});

test('ASSIGNED for over 15 min (driver still pinging) -> requeue', async () => {
  const e = await makeEnv();
  await busy(e, 'd1', 'o1', { ts: T0 + 16 * 60_000 });
  await e.sweepers.sweepDrivers(T0 + 14 * 60_000);
  assert.equal(e.calls.length, 0);
  await e.sweepers.sweepDrivers(T0 + 16 * 60_000);
  assert.equal(e.calls[0][0], 'requeue');
  assert.equal(e.calls[0][2].reason, 'ASSIGNED_TIMEOUT');
});

test('PICKED_UP over 1 h -> flagStuck + OrderStuck once', async () => {
  const e = await makeEnv();
  await busy(e, 'd1', 'o1', { phase: 'PICKED_UP', ts: T0 + 3_700_000 });
  await e.sweepers.sweepStuck(T0 + 3_599_000);
  assert.equal(e.calls.length, 0);
  await e.sweepers.sweepStuck(T0 + 3_700_000);
  await e.sweepers.sweepStuck(T0 + 3_730_000);
  assert.deepEqual(e.calls, [['flagStuck', 'o1']]);
  assert.equal(e.published.filter((m) => m.type === 'OrderStuck').length, 1);
  assert.deepEqual(await e.redis.smembers('gf:dispatch:stuck:danang'), ['o1']);
});

test('terminal OrderStatusChanged frees the driver (only if still bound to that order)', async () => {
  const e = await makeEnv();
  for (const to of ['DELIVERED', 'CANCELLED', 'FAILED']) {
    await busy(e, 'd1', 'o1');
    await e.intake.onOrderEvent({ orderId: 'o1', toState: to, driverId: 'd1' });
    const d = await e.redis.hgetall(keys.drv('d1'));
    assert.equal(d.status, 'AVAILABLE', to);
    assert.equal(d.orderId, undefined);
  }
  await busy(e, 'd1', 'o9'); // newer assignment must survive a late event for o1
  await e.intake.onOrderEvent({ orderId: 'o1', toState: 'DELIVERED', driverId: 'd1' });
  assert.equal(await e.redis.hget(keys.drv('d1'), 'status'), 'BUSY');
  await e.addDriver('off', { status: 'OFFLINE', orderId: 'o2' });
  await e.intake.onOrderEvent({ orderId: 'o2', toState: 'DELIVERED', driverId: 'off' });
  assert.equal(await e.redis.hget(keys.drv('off'), 'status'), 'AVAILABLE'); // bound to o2 -> freed
});

test('intake: SEARCHING_DRIVER enqueues once (stale event ignored), ASSIGNED removes job, PICKED_UP sets phase', async () => {
  const e = await makeEnv();
  await e.intake.onOrderEvent({ orderId: 'o1', toState: 'SEARCHING_DRIVER' }, T0);
  await e.intake.onOrderEvent({ orderId: 'o1', toState: 'SEARCHING_DRIVER' }, T0 + 10);
  assert.equal(await e.redis.zcard(keys.dispatchPending), 1);
  assert.equal((await e.queue.getJob('o1')).startedAtMs, T0);
  await e.intake.onOrderEvent({ orderId: 'o1', toState: 'ASSIGNED', driverId: 'd1' });
  assert.equal(await e.queue.exists('o1'), false);
  const e2 = await makeEnv({ orderOverrides: { getOrder: async () => ({ status: 'ASSIGNED' }) } });
  await e2.intake.onOrderEvent({ orderId: 'o3', toState: 'SEARCHING_DRIVER' });
  assert.equal(await e2.queue.exists('o3'), false);
  await busy(e, 'd1', 'o5');
  await e.intake.onOrderEvent({ orderId: 'o5', toState: 'PICKED_UP', driverId: 'd1' }, T0 + 99);
  assert.equal(await e.redis.hget(keys.drv('d1'), 'phase'), 'PICKED_UP');
});

test('reconcile enqueues searching orders from order-service', async () => {
  const e = await makeEnv({
    orderOverrides: {
      listSearching: async () => [
        {
          orderId: 'a',
          cityId: 'danang',
          serviceType: 'RIDE',
          pickup: { lat: 1, lng: 2 },
          dropoff: { lat: 3, lng: 4 },
          distanceM: 10,
          fareVnd: 1,
          cashVnd: 1,
          searchStartedAtMs: T0 - 50_000,
        },
      ],
    },
  });
  assert.equal(await e.intake.reconcile(T0), 1);
  assert.equal((await e.queue.getJob('a')).startedAtMs, T0 - 50_000);
});
