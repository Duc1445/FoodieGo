import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import RedisMock from 'ioredis-mock';
import { keys, channels, publish, verifyInternalToken, authJwt } from '../src/index.js';

const SECRET = process.env.JWT_SECRET || 'supersecretjwtkey';
const run = (mw, headers = {}) =>
  new Promise((resolve) => {
    const req = { headers };
    const res = {
      status(c) {
        this.code = c;
        return this;
      },
      json(b) {
        resolve({ code: this.code, body: b, req });
      },
    };
    mw(req, res, () => resolve({ code: 200, req }));
  });

test('keys', () => {
  assert.equal(keys.lockOrder('x'), 'gf:lock:order:x');
  assert.equal(keys.geo('danang'), 'gf:geo:danang');
  assert.equal(keys.drv('d1'), 'gf:drv:d1');
  assert.equal(keys.job('o1'), 'gf:job:o1');
  assert.equal(keys.dispatchPending, 'gf:dispatch:pending');
});

test('channels', () => {
  assert.equal(channels.city('danang'), 'gf:rt:city:danang');
  assert.equal(channels.driver('d'), 'gf:rt:driver:d');
  assert.equal(channels.order('o'), 'gf:rt:order:o');
  assert.equal(channels.ctlBots, 'gf:ctl:bots');
});

test('publish adds ts', async () => {
  const pub = new RedisMock();
  const sub = new RedisMock();
  await sub.subscribe('c');
  const got = new Promise((r) => sub.on('message', (_c, m) => r(JSON.parse(m))));
  await publish(pub, 'c', { type: 'X' });
  const msg = await got;
  assert.equal(msg.type, 'X');
  assert.equal(typeof msg.ts, 'number');
});

test('authJwt', async () => {
  const mw = authJwt(['driver']);
  assert.equal((await run(mw)).code, 401);
  const cust = jwt.sign({ id: 'u1', role: 'customer' }, SECRET);
  assert.equal((await run(mw, { authorization: `Bearer ${cust}` })).code, 403);
  const drv = jwt.sign({ id: 'd1', role: 'driver' }, SECRET);
  const r = await run(mw, { authorization: `Bearer ${drv}` });
  assert.equal(r.code, 200);
  assert.equal(r.req.user.id, 'd1');
});

test('verifyInternalToken', () => {
  assert.equal(verifyInternalToken({ headers: { 'x-internal-token': 'wrong' } }), false);
  assert.equal(verifyInternalToken({ headers: {} }), false);
  assert.equal(
    verifyInternalToken({ headers: { 'x-internal-token': 'dev-only-internal-token' } }),
    true,
  );
});
