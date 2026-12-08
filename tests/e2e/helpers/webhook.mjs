import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';
import { gw } from './http.mjs';

export function signWebhookPayload(
  rawBody,
  {
    secret = CONFIG.WEBHOOK_SECRET,
    timestampSec = Math.floor(Date.now() / 1000),
    webhookId,
  } = {}
) {
  const payloadToSign = `${webhookId}.${timestampSec}.${rawBody}`;
  return crypto.createHmac('sha256', secret).update(payloadToSign).digest('hex');
}

/** Body the PSP really sends: it refers to the payment id, not the order id. */
export function pspBody(paymentId, status, extra = {}) {
  return {
    event: 'payment.updated',
    data: { tx_id: `tx-${crypto.randomUUID()}`, reference: paymentId, status },
    ...extra,
  };
}

export async function sendWebhook({
  rawBody,
  body,
  webhookId = `wh-${crypto.randomUUID()}`,
  timestampSec = Math.floor(Date.now() / 1000),
  signature,
  omitSignature = false,
  omitWebhookId = false,
  omitTimestamp = false,
  secret = CONFIG.WEBHOOK_SECRET,
  headers = {},
  token,
} = {}) {
  const raw = rawBody !== undefined ? rawBody : JSON.stringify(body ?? {});
  const sig =
    signature !== undefined
      ? signature
      : signWebhookPayload(raw, { secret, timestampSec, webhookId });

  const reqHeaders = { ...headers };
  if (!omitSignature && sig !== null && sig !== undefined) {
    reqHeaders['X-Signature'] = sig;
  }
  if (!omitTimestamp && timestampSec !== null && timestampSec !== undefined) {
    reqHeaders['X-Timestamp'] = String(timestampSec);
  }
  if (!omitWebhookId && webhookId !== null && webhookId !== undefined) {
    reqHeaders['X-Webhook-Id'] = webhookId;
  }

  return gw('POST', '/api/v1/payments/webhook', {
    token,
    body: raw,
    contentType: 'application/json',
    headers: reqHeaders,
  });
}
