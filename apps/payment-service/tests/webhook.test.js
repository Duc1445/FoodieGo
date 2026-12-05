import { jest } from '@jest/globals';
import { signWebhook, verifyWebhookSignature } from '../src/domain/webhook-signature.js';
import { WebhookController } from '../src/routes/webhook.controller.js';

const SECRET = 'test-secret';
const now = () => Math.floor(Date.now() / 1000);

function call(controller, { body, ts = now(), id = 'wh-1', sign = true, signature, headers = {} }) {
  const raw = JSON.stringify(body);
  const req = {
    body: Buffer.from(raw),
    headers: {
      'x-webhook-id': id,
      'x-timestamp': String(ts),
      'x-signature': signature ?? (sign ? signWebhook(raw, SECRET, ts, id) : undefined),
      ...headers,
    },
  };
  const res = {
    statusCode: 0,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    send(b) {
      this.body = b;
      return this;
    },
  };
  return controller.handlePaymentWebhook(req, res).then(() => res);
}

describe('webhook signature (R8)', () => {
  const body = {
    id: 'wh-1',
    event: 'payment.updated',
    data: { reference: 'p1', status: 'AUTHORIZED' },
  };

  test('pure verification: ok / forged / missing / stale (+-300s)', () => {
    const raw = JSON.stringify(body);
    const ok = {
      rawBody: raw,
      signature: signWebhook(raw, SECRET, now(), 'a'),
      timestampSec: now(),
      webhookId: 'a',
    };
    expect(verifyWebhookSignature(ok, SECRET).ok).toBe(true);
    expect(verifyWebhookSignature({ ...ok, signature: 'ab'.repeat(32) }, SECRET)).toMatchObject({
      ok: false,
      status: 401,
      code: 'BAD_SIGNATURE',
    });
    expect(verifyWebhookSignature({ ...ok, signature: 'zz' }, SECRET).status).toBe(401);
    expect(verifyWebhookSignature({ ...ok, signature: undefined }, SECRET).status).toBe(401);
    // the id and timestamp are bound into the MAC
    expect(verifyWebhookSignature({ ...ok, webhookId: 'b' }, SECRET).code).toBe('BAD_SIGNATURE');
    const old = now() - 301;
    const stale = { ...ok, timestampSec: old, signature: signWebhook(raw, SECRET, old, 'a') };
    expect(verifyWebhookSignature(stale, SECRET)).toMatchObject({
      ok: false,
      status: 401,
      code: 'STALE_TIMESTAMP',
    });
    const edge = now() - 299;
    expect(
      verifyWebhookSignature(
        { ...ok, timestampSec: edge, signature: signWebhook(raw, SECRET, edge, 'a') },
        SECRET,
      ).ok,
    ).toBe(true);
  });

  test('controller: forged 401, stale 401, replay 409, valid 200 - no inbox write unless accepted', async () => {
    const seen = new Set();
    const repo = {
      persistWebhookInbox: jest.fn(async (id) => (seen.has(id) ? false : (seen.add(id), true))),
    };
    const c = new WebhookController(repo, { default: SECRET });

    const forged = await call(c, { body, signature: 'ab'.repeat(32) });
    expect(forged.statusCode).toBe(401);
    const unsigned = await call(c, { body, sign: false });
    expect(unsigned.statusCode).toBe(401);
    const stale = await call(c, { body, ts: now() - 301 });
    expect(stale.statusCode).toBe(401);
    expect(repo.persistWebhookInbox).not.toHaveBeenCalled();

    const ok = await call(c, { body, id: 'wh-ok' });
    expect(ok.statusCode).toBe(200);
    const replay = await call(c, { body, id: 'wh-ok' });
    expect(replay.statusCode).toBe(409);
    expect(replay.body.error).toBe('REPLAYED_WEBHOOK');
    expect(repo.persistWebhookInbox).toHaveBeenCalledTimes(2);
  });
});
