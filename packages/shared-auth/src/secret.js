export const DEFAULT_JWT_SECRET = 'dev-only-jwt-secret';

export function requireSecret(value, defaultValue = DEFAULT_JWT_SECRET) {
  const isMissing = typeof value !== 'string' || !value.trim();
  const secret = isMissing ? defaultValue : value;
  if (process.env.NODE_ENV === 'production' && (isMissing || secret === defaultValue)) {
    throw new Error('Refusing to start with default secret');
  }
  return secret;
}
