import { jest } from '@jest/globals';
import { signWebhook } from '../src/domain/webhook-signature.js';

const ORDER = '11111111-1111-4111-8111-111111111111';
const persistWebhookInbox = jest.fn(async () => true);

jest.unstable_mockModule('../src/infrastructure/payment.repository.js', () => ({
  PaymentRepository: class {
    persistWebhookInbox = persistWebhookInbox;
    async getPaymentByOrderId() {
      return { id: 'p1', order_id: ORDER, status: 'AUTHORIZED', amount: '75000.00' };
    }
  },
}));

const saved = { ...process.env };
let server;
let base;

beforeAll(async () => {
  process.env.INTERNAL_SERVICE_TOKEN = 'tkn';
  process.env.WEBHOOK_SECRET = 'real-secret';
  delete process.env.WEBHOOK_SECRET_V1;
  const { default: app } = await import('../src/app.js');
  await new Promise((r) => {
    server = app.listen(0, r);
  });
  base = `http://127.0.0.1:${server.address().port}`;
}, 30_000); // first import of the app is slow
afterAll(async () => {
  process.env = saved;
  await new Promise((r) => server.close(r));
});

test('a payment can only be read with the internal token', async () => {
  const read = (headers) => fetch(`${base}/payments/${ORDER}`, { headers });
  for (const headers of [{}, { 'x-internal-token': '' }, { 'x-internal-token': 'wrong' }]) {
    const r = await read(headers);
    expect(r.status).toBe(401);
    expect(await r.text()).not.toContain('75000');
  }
  const ok = await read({ 'x-internal-token': 'tkn' });
  expect(ok.status).toBe(200);
  expect((await ok.json()).payment).toMatchObject({ orderId: ORDER, status: 'AUTHORIZED' });
  expect((await fetch(`${base}/health`)).status).toBe(200);
});

test('once WEBHOOK_SECRET is set, the development secret opens no key id', async () => {
  const send = (secret, keyId) => {
    const body = JSON.stringify({ event: 'payment.updated', data: {} });
    const ts = Math.floor(Date.now() / 1000);
    return fetch(`${base}/webhook/payment`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-key-id': keyId,
        'x-webhook-id': 'wh-1',
        'x-timestamp': String(ts),
        'x-signature': signWebhook(body, secret, ts, 'wh-1'),
      },
      body,
    });
  };
  for (const keyId of ['default', 'v1', 'unknown']) {
    expect((await send('mock-secret', keyId)).status).toBe(401);
  }
  expect(persistWebhookInbox).not.toHaveBeenCalled();
  expect((await send('real-secret', 'default')).status).toBe(200);
});

test('production refuses a missing or default webhook secret', async () => {
  const { webhookSecrets } = await import('../src/config/secrets.js');
  process.env.NODE_ENV = 'production';
  expect(() => webhookSecrets({})).toThrow('default secret');
  expect(() => webhookSecrets({ WEBHOOK_SECRET: 'mock-secret' })).toThrow('default secret');
  expect(() => webhookSecrets({ WEBHOOK_SECRET: 'a', WEBHOOK_SECRET_V1: 'mock-secret' })).toThrow(
    'default secret',
  );
  expect(webhookSecrets({ WEBHOOK_SECRET: 'a' })).toEqual({ default: 'a' });
  expect(webhookSecrets({ WEBHOOK_SECRET: 'a', WEBHOOK_SECRET_V1: 'b' })).toEqual({
    default: 'a',
    v1: 'b',
  });
});
