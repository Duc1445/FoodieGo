import { createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_SKEW_SEC = 300;

/** HMAC-SHA256 over `${webhookId}.${timestampSec}.${rawBody}` (binds id + time to the body). */
export const signWebhook = (rawBody, secret, timestampSec, webhookId) =>
  createHmac('sha256', secret).update(`${webhookId}.${timestampSec}.${rawBody}`).digest('hex');

/**
 * Pure verification (replay detection is the caller's job, after this passes).
 * Returns { ok: true } or { ok: false, status: 401, code }.
 */
export function verifyWebhookSignature(
  { rawBody, signature, timestampSec, webhookId },
  secret,
  nowSec = Math.floor(Date.now() / 1000),
) {
  const fail = (code) => ({ ok: false, status: 401, code });
  if (!signature || !webhookId || timestampSec === undefined || timestampSec === '') {
    return fail('MISSING_HEADERS');
  }
  const ts = Number(timestampSec);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > MAX_SKEW_SEC) return fail('STALE_TIMESTAMP');

  const want = Buffer.from(signWebhook(rawBody, secret, timestampSec, webhookId), 'hex');
  const given = Buffer.from(String(signature), 'hex');
  if (given.length !== want.length || !timingSafeEqual(given, want)) return fail('BAD_SIGNATURE');
  return { ok: true };
}
