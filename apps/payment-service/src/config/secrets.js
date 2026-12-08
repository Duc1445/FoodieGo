import { requireSecret } from '@foodiego/shared-auth';

const DEFAULT_WEBHOOK_SECRET = 'mock-secret';

/**
 * Webhook signing secrets by key id (`x-key-id`). Key `v1` (rotation) exists only when its own
 * variable is set. Throws at startup in production when a secret is missing or still the default.
 */
export function webhookSecrets(env = process.env) {
  const secrets = { default: requireSecret(env.WEBHOOK_SECRET, DEFAULT_WEBHOOK_SECRET) };
  if (env.WEBHOOK_SECRET_V1) {
    secrets.v1 = requireSecret(env.WEBHOOK_SECRET_V1, DEFAULT_WEBHOOK_SECRET);
  }
  return secrets;
}
