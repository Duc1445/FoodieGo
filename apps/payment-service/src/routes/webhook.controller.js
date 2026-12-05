import crypto from 'crypto';
import { logger, metrics } from '../context.js';
import { withSpan, extractTraceContext, runWithContext } from '@foodiego/tracing';
import { verifyWebhookSignature } from '../domain/webhook-signature.js';

export class WebhookController {
  constructor(repository, secretMapping) {
    this.repository = repository;
    this.secretMapping = secretMapping;
  }

  /** 401 missing/forged/stale, 409 replayed webhook id, 200 accepted. No state change unless 200. */
  async handlePaymentWebhook(req, res) {
    const traceparentHeader = req.headers['traceparent'] || req.headers['x-trace-id'];
    let activeContext;
    if (traceparentHeader) {
      activeContext = await extractTraceContext({ traceparent: traceparentHeader });
    }

    const doWork = async () => {
      return await withSpan('Webhook', async (span) => {
        const startWebhook = process.hrtime.bigint();
        try {
          const rawBody = Buffer.isBuffer(req.body)
            ? req.body.toString('utf8')
            : String(req.body ?? '');
          const signature = req.headers['x-signature'];
          const webhookId = req.headers['x-webhook-id'];
          span.setAttribute('webhook.id', webhookId || 'missing');

          // Resolve secret using kid (key rotation); unknown kid -> default secret
          const kid = req.headers['x-key-id'] || req.headers['kid'];
          const secretToUse = this.secretMapping[kid] || this.secretMapping['default'];

          const verdict = await withSpan('Verify Signature', async () =>
            verifyWebhookSignature(
              { rawBody, signature, timestampSec: req.headers['x-timestamp'], webhookId },
              secretToUse,
            ),
          );
          if (!verdict.ok) {
            logger.warn({ code: verdict.code, webhookId }, 'Webhook rejected');
            metrics.increment('payment_signature_failed_total');
            span.setStatus({ code: 2, message: verdict.code });
            return res.status(verdict.status).json({ error: verdict.code });
          }

          let payload;
          try {
            payload = JSON.parse(rawBody);
          } catch {
            return res.status(400).json({ error: 'INVALID_JSON' });
          }
          const providerEventId = payload.id || webhookId;
          const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');

          // Persist to Inbox; the unique webhook id is the replay guard.
          const isNew = await this.repository.persistWebhookInbox(
            webhookId,
            'MOCK_GATEWAY',
            providerEventId,
            signature,
            payloadHash,
            payload,
            traceparentHeader,
          );
          if (!isNew) {
            metrics.increment('payment_webhook_duplicate_total');
            span.setStatus({ code: 1, message: 'Replayed webhook' });
            return res.status(409).json({ error: 'REPLAYED_WEBHOOK' });
          }

          logger.info({ webhookId, providerEventId }, 'Webhook persisted to Inbox');
          span.setStatus({ code: 1, message: 'OK' });
          const endWebhook = process.hrtime.bigint();
          metrics.observe(
            'payment_webhook_processing_duration_seconds',
            Number(endWebhook - startWebhook) / 1e9,
          );
          return res.status(200).json({ ok: true });
        } catch (err) {
          logger.error({ err }, 'Webhook controller failure');
          span.recordException(err);
          span.setStatus({ code: 2, message: err.message });
          return res.status(500).json({ error: 'INTERNAL' });
        }
      });
    };

    if (activeContext) {
      return await runWithContext(activeContext, doWork);
    }
    return await doWork();
  }
}
