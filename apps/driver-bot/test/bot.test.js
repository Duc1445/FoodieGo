import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { haversineM } from '@foodiego/geo';
import { Bot } from '../src/bot.js';
import { Fleet } from '../src/fleet.js';

// 5x5 grid of road nodes, ~111 m apart; route = L-shaped path (row first, then column).
const N = (i) => [16 + Math.floor(i / 5) * 0.001, 108 + (i % 5) * 0.001];
const nearest = (lat, lng) => {
  let best = 0;
  for (let i = 0; i < 25; i++)
    if (haversineM(N(i), [lat, lng]) < haversineM(N(best), [lat, lng])) best = i;
  return best;
};
const graph = {
  node: N,
  randomNode: (rng) => Math.floor(rng() * 25),
  nearestNode: nearest,
  route(from, to) {
    const a = nearest(...from),
      b = nearest(...to);
    const pts = [N(a)];
    const [ra, ca, rb, cb] = [Math.floor(a / 5), a % 5, Math.floor(b / 5), b % 5];
    for (let c = ca; c !== cb; c += Math.sign(cb - ca))
      pts.push(N(ra * 5 + c + Math.sign(cb - ca)));
    for (let r = ra; r !== rb; r += Math.sign(rb - ra))
      pts.push(N((r + Math.sign(rb - ra)) * 5 + cb));
    return { polyline: pts, distanceM: 0 };
  },
};
// every grid line is on the road: a point is on-road if it lies on a row or column of the grid
const onRoad = ([la, ln]) => {
  const near = (v, base) => Math.abs((v - base) / 0.001 - Math.round((v - base) / 0.001)) < 1e-6;
  return near(la, 16) || near(ln, 108);
};

function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup(rng) {
  const calls = [];
  const rec =
    (name) =>
    async (...a) => {
      calls.push([name, ...a]);
      return {};
    };
  const http = {
    login: async (...a) => {
      calls.push(['login', ...a]);
      return { token: 't' };
    },
    online: rec('online'),
    offline: rec('offline'),
    ping: rec('ping'),
    acceptOffer: rec('accept'),
    driverStatus: rec('status'),
  };
  let onMsg;
  const ws = (_t, cb) => {
    onMsg = cb;
    return { close() {} };
  };
  const bot = new Bot({ email: 'b@x', cityId: 'danang', graph, http, ws, rng });
  return { bot, calls, send: (m) => onMsg(m) };
}
const names = (calls, n) => calls.filter((c) => c[0] === n);
const flush = () => new Promise((r) => setImmediate(r));
async function advance(ms) {
  for (let t = 0; t < ms; t += 1000) {
    mock.timers.tick(1000);
    for (let i = 0; i < 5; i++) await flush();
  }
}

test('login, online, then a ping every 3 s, <=30 m apart and on the road', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const { bot, calls } = setup(seeded(7));
    await bot.start();
    assert.deepEqual(
      calls.slice(0, 2).map((c) => c[0]),
      ['login', 'online'],
    );
    await advance(60000);
    await bot.stop();
    const pings = names(calls, 'ping').map((c) => c[1]);
    assert.equal(pings.length, 20);
    for (const p of pings) assert.ok(onRoad([p.lat, p.lng]), 'ping on road');
    for (let i = 1; i < pings.length; i++) {
      const d = haversineM([pings[i - 1].lat, pings[i - 1].lng], [pings[i].lat, pings[i].lng]);
      assert.ok(d <= 30, `step ${d} m`);
      assert.equal(pings[i].recordedAtMs - pings[i - 1].recordedAtMs, 3000);
    }
  } finally {
    mock.timers.reset();
  }
});

test('offer: rng<0.85 accepts after 2-6 s; rng>=0.85 does nothing', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const offer = {
      type: 'DispatchOffer',
      orderId: 'o1',
      pickup: { lat: 16.002, lng: 108.002 },
      dropoff: { lat: 16.003, lng: 108.003 },
    };
    const a = setup(() => 0.5);
    await a.bot.start();
    a.send(offer);
    await advance(1000);
    assert.equal(names(a.calls, 'accept').length, 0);
    await advance(4000);
    assert.deepEqual(names(a.calls, 'accept'), [['accept', 'o1']]);
    await a.bot.stop();

    const b = setup(() => 0.9);
    await b.bot.start();
    b.send(offer);
    await advance(10000);
    assert.equal(names(b.calls, 'accept').length, 0);
    await b.bot.stop();
  } finally {
    mock.timers.reset();
  }
});

test('accepted ride: PICKED_UP at pickup then DELIVERED at dropoff', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const { bot, calls, send } = setup(() => 0.5);
    await bot.start();
    send({
      type: 'DispatchOffer',
      orderId: 'o2',
      pickup: { lat: 16.003, lng: 108.001 },
      dropoff: { lat: 16.003, lng: 108.004 },
    });
    await advance(300000);
    await bot.stop();
    const st = names(calls, 'status').map((c) => c.slice(1));
    assert.deepEqual(st, [
      ['o2', 'PICKED_UP'],
      ['o2', 'DELIVERED'],
    ]);
  } finally {
    mock.timers.reset();
  }
});

test('dead zone: no ping for 45 s, then one batch of ~15', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const { bot, calls } = setup(seeded(3));
    await bot.start();
    await advance(6000);
    const before = names(calls, 'ping').length;
    bot.enterDeadZone(45);
    await advance(44000);
    assert.equal(names(calls, 'ping').length, before);
    await advance(4000);
    const after = names(calls, 'ping').slice(before);
    const batches = after.filter((c) => c[1].pings);
    assert.equal(batches.length, 1);
    assert.ok(batches[0][1].pings.length >= 14 && batches[0][1].pings.length <= 16);
    await bot.stop();
  } finally {
    mock.timers.reset();
  }
});

test('fleet: setCount scales up/down and respects disabled cities', async () => {
  const started = [],
    stopped = [];
  const accounts = Array.from({ length: 5 }, (_, i) => ({ email: `e${i}`, cityId: 'hue' }));
  const fleet = new Fleet({
    accounts,
    makeBot: (a) => ({
      email: a.email,
      start: async () => started.push(a.email),
      stop: async () => stopped.push(a.email),
      enterDeadZone() {},
    }),
    log: { error() {} },
  });
  fleet.setEnabledCities(['danang']);
  fleet.setCount('hue', 3);
  assert.equal(fleet.count('hue'), 0);
  fleet.setEnabledCities(['danang', 'hue']);
  assert.equal(fleet.count('hue'), 3);
  fleet.setCount('hue', 1);
  assert.equal(fleet.count('hue'), 1);
  assert.equal(stopped.length, 2);
});

test('requeue: order moving back to SEARCHING_DRIVER resets the bot so it accepts new offers', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const { bot, calls, send } = setup(() => 0.5);
    await bot.start();
    const offer = (id) => ({
      type: 'DispatchOffer',
      orderId: id,
      pickup: { lat: 16.003, lng: 108.001 },
      dropoff: { lat: 16.003, lng: 108.004 },
    });
    send(offer('o1'));
    await advance(7000);
    assert.equal(names(calls, 'accept').length, 1);
    send({ type: 'OrderStatusChanged', orderId: 'o1', from: 'ASSIGNED', to: 'SEARCHING_DRIVER' });
    send(offer('o3'));
    await advance(7000);
    assert.deepEqual(
      names(calls, 'accept').map((c) => c[1]),
      ['o1', 'o3'],
    );
    await bot.stop();
  } finally {
    mock.timers.reset();
  }
});

test('arrive: 403 NOT_YOUR_ORDER resets the bot instead of retrying forever', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  try {
    const { bot, calls, send } = setup(() => 0.5);
    bot.http.driverStatus = async (...a) => {
      calls.push(['status', ...a]);
      throw Object.assign(new Error('nope'), { status: 403 });
    };
    await bot.start();
    send({
      type: 'DispatchOffer',
      orderId: 'o4',
      pickup: { lat: 16.003, lng: 108.001 },
      dropoff: { lat: 16.003, lng: 108.004 },
    });
    await advance(120000);
    assert.equal(names(calls, 'status').length, 1, 'one failed attempt, then idle');
    await bot.stop();
  } finally {
    mock.timers.reset();
  }
});

test('fleet: a bot whose login fails is dropped from running and retried with backoff', async () => {
  let attempts = 0;
  const fleet = new Fleet({
    accounts: [{ email: 'e0', cityId: 'hue' }],
    makeBot: (a) => ({
      email: a.email,
      start: async () => {
        if (++attempts < 2) throw new Error('429');
      },
      stop: async () => {},
      enterDeadZone() {},
    }),
    log: { error() {} },
  });
  fleet.retryMs = [100];
  fleet.setCount('hue', 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(attempts, 1);
  assert.equal(fleet.count('hue'), 0, 'failed bot not counted');
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(attempts, 2);
  assert.equal(fleet.count('hue'), 1);
});
