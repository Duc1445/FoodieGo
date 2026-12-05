import crypto from 'node:crypto';
import { ACCOUNTS, CONFIG } from './config.mjs';
import { gw, unwrap } from './http.mjs';

const tokenCache = new Map();

function base64UrlEncode(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  return buf.toString('base64url');
}

export async function login(email, password = CONFIG.DEMO_PASSWORD, { fresh = false } = {}) {
  const cacheKey = `${email}:${password}`;
  if (!fresh && tokenCache.has(cacheKey)) {
    return tokenCache.get(cacheKey);
  }
  const res = await gw('POST', '/api/v1/auth/login', {
    body: { email, password },
  });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: status=${res.status} body=${res.text}`);
  }
  const payload = unwrap(res.data);
  const token = payload?.token || res.data?.token;
  const user = payload?.user || res.data?.user;
  if (!token) {
    throw new Error(`Login response missing token for ${email}: ${res.text}`);
  }
  const session = { token, user, raw: res.data };
  tokenCache.set(cacheKey, session);
  return session;
}

export async function loginAccount(accountKey, opts = {}) {
  const acc = ACCOUNTS[accountKey];
  if (!acc) {
    throw new Error(`Unknown demo account key: ${accountKey}`);
  }
  return login(acc.email, acc.password, opts);
}

export function clearAuthCache() {
  tokenCache.clear();
}

export function signHs256Jwt(
  payload,
  secret = CONFIG.JWT_SECRET,
  { expiresInSec = 3600, header = { alg: 'HS256', typ: 'JWT' } } = {}
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = {
    iat: nowSec,
    ...(expiresInSec !== undefined ? { exp: nowSec + expiresInSec } : {}),
    ...payload,
  };
  const headerB64 = base64UrlEncode(JSON.stringify(header));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

export function buildAlgNoneJwt(payload = { id: ACCOUNTS.admin.id, role: 'admin' }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(
    JSON.stringify({ iat: nowSec, exp: nowSec + 3600, ...payload })
  );
  return `${headerB64}.${payloadB64}.`;
}

export function buildExpiredJwt(payload = { id: ACCOUNTS.customer1.id, role: 'customer' }, secret = CONFIG.JWT_SECRET) {
  return signHs256Jwt(payload, secret, { expiresInSec: -120 });
}

export function buildWrongSecretJwt(
  payload = { id: ACCOUNTS.customer1.id, role: 'customer' },
  wrongSecret = 'attacker-wrong-jwt-secret'
) {
  return signHs256Jwt(payload, wrongSecret, { expiresInSec: 3600 });
}

export function buildTamperedPayloadJwt(validToken, patchedClaims) {
  const parts = String(validToken).split('.');
  if (parts.length !== 3) {
    throw new Error('Cannot tamper malformed JWT');
  }
  const decoded = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  const tamperedB64 = base64UrlEncode(JSON.stringify({ ...decoded, ...patchedClaims }));
  return `${parts[0]}.${tamperedB64}.${parts[2]}`;
}

export function buildMalformedJwt() {
  return 'not.a.valid.jwt';
}
