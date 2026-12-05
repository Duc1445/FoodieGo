import { createHmac, timingSafeEqual } from 'node:crypto';

const enc = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const mac = (data, secret) => createHmac('sha256', secret).update(data).digest();

export function signJwt(
  claims,
  secret,
  { expiresInSec = 3600, nowSec = Math.floor(Date.now() / 1000) } = {},
) {
  const header = enc({ alg: 'HS256', typ: 'JWT' });
  const payload = enc({ ...claims, iat: nowSec, exp: nowSec + expiresInSec });
  const data = `${header}.${payload}`;
  return `${data}.${mac(data, secret).toString('base64url')}`;
}

export function verifyJwt(token, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || !secret) {
    return { valid: false, reason: 'MALFORMED' };
  }
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return { valid: false, reason: 'MALFORMED' };
  }

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!header || header.alg !== 'HS256') {
      return { valid: false, reason: 'BAD_ALG' };
    }

    const given = Buffer.from(parts[2], 'base64url');
    const want = mac(`${parts[0]}.${parts[1]}`, secret);
    if (
      given.toString('base64url') !== parts[2] ||
      given.length !== want.length ||
      !timingSafeEqual(given, want)
    ) {
      return { valid: false, reason: 'BAD_SIGNATURE' };
    }

    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!claims || typeof claims.exp !== 'number' || !(claims.exp > nowSec)) {
      return { valid: false, reason: 'EXPIRED' };
    }

    return { valid: true, claims };
  } catch {
    return { valid: false, reason: 'MALFORMED' };
  }
}

export function normalizeRole(role) {
  return typeof role === 'string' ? role.trim().toUpperCase() : '';
}

export function normalizeUserClaims(claims) {
  if (!claims || typeof claims !== 'object') {
    return null;
  }
  const subject = claims.sub ?? claims.id ?? null;
  const id = claims.id ?? claims.sub ?? null;
  const normalizedRole = normalizeRole(claims.role);

  return {
    ...claims,
    id,
    sub: subject,
    role: claims.role ?? (normalizedRole || null),
    normalizedRole,
  };
}
