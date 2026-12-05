import { jest } from '@jest/globals';
import {
  authenticate,
  authorize,
  DEFAULT_JWT_SECRET,
  normalizeRole,
  normalizeUserClaims,
  requireSecret,
  signJwt,
  verifyJwt,
} from '../src/index.js';

const toBase64Url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

describe('@foodiego/shared-auth R8 security guard, HS256 JWT & RBAC', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  test('requireSecret refuses default or empty secret in production and allows dev fallback otherwise', () => {
    process.env.NODE_ENV = 'development';
    expect(requireSecret(undefined, DEFAULT_JWT_SECRET)).toBe(DEFAULT_JWT_SECRET);
    expect(requireSecret('', DEFAULT_JWT_SECRET)).toBe(DEFAULT_JWT_SECRET);
    expect(requireSecret('   ', DEFAULT_JWT_SECRET)).toBe(DEFAULT_JWT_SECRET);

    process.env.NODE_ENV = 'production';
    expect(() => requireSecret(undefined, DEFAULT_JWT_SECRET)).toThrow(
      'Refusing to start with default secret',
    );
    expect(() => requireSecret('', DEFAULT_JWT_SECRET)).toThrow(
      'Refusing to start with default secret',
    );
    expect(() => requireSecret('   ', DEFAULT_JWT_SECRET)).toThrow(
      'Refusing to start with default secret',
    );
    expect(() => requireSecret(DEFAULT_JWT_SECRET, DEFAULT_JWT_SECRET)).toThrow(
      'Refusing to start with default secret',
    );
    expect(requireSecret('super-strong-prod-secret-123', DEFAULT_JWT_SECRET)).toBe(
      'super-strong-prod-secret-123',
    );
  });

  test('signJwt and verifyJwt validate HS256 tokens and reject alg=none, tampered, malformed, and expired tokens', () => {
    const nowSec = 1_700_000_000;
    const secret = 'test-secret-key';
    const token = signJwt({ sub: 'user-1', role: 'CUSTOMER' }, secret, {
      expiresInSec: 600,
      nowSec,
    });

    const ok = verifyJwt(token, secret, nowSec + 100);
    expect(ok.valid).toBe(true);
    expect(ok.claims.sub).toBe('user-1');
    expect(ok.claims.role).toBe('CUSTOMER');

    // Wrong secret -> BAD_SIGNATURE (uses timingSafeEqual)
    expect(verifyJwt(token, 'wrong-secret', nowSec + 100)).toEqual({
      valid: false,
      reason: 'BAD_SIGNATURE',
    });

    // Tampered payload -> BAD_SIGNATURE
    const parts = token.split('.');
    const tamperedPayload = toBase64Url({
      sub: 'admin-1',
      role: 'ADMIN',
      iat: nowSec,
      exp: nowSec + 600,
    });
    expect(verifyJwt(`${parts[0]}.${tamperedPayload}.${parts[2]}`, secret, nowSec + 100)).toEqual({
      valid: false,
      reason: 'BAD_SIGNATURE',
    });

    // alg: none -> BAD_ALG
    const algNoneHeader = toBase64Url({ alg: 'none', typ: 'JWT' });
    const algNoneToken = `${algNoneHeader}.${parts[1]}.`;
    expect(verifyJwt(algNoneToken, secret, nowSec + 100)).toEqual({
      valid: false,
      reason: 'MALFORMED',
    });
    const algNoneWithSig = `${algNoneHeader}.${parts[1]}.fakesig`;
    expect(verifyJwt(algNoneWithSig, secret, nowSec + 100)).toEqual({
      valid: false,
      reason: 'BAD_ALG',
    });

    // Expired -> EXPIRED (exp <= nowSec)
    expect(verifyJwt(token, secret, nowSec + 600)).toEqual({
      valid: false,
      reason: 'EXPIRED',
    });
    expect(verifyJwt(token, secret, nowSec + 700)).toEqual({
      valid: false,
      reason: 'EXPIRED',
    });

    // Malformed
    expect(verifyJwt('not-a-jwt', secret, nowSec)).toEqual({
      valid: false,
      reason: 'MALFORMED',
    });

    // SA-04: Non-canonical base64url signatures with trailing == or ! must be rejected
    expect(verifyJwt(`${token}==`, secret, nowSec + 100).valid).toBe(false);
    expect(verifyJwt(`${token}!`, secret, nowSec + 100).valid).toBe(false);
  });

  test('normalizeRole and normalizeUserClaims handle both { id, lowercase } and { sub, UPPERCASE }', () => {
    expect(normalizeRole(' customer ')).toBe('CUSTOMER');
    expect(normalizeRole('ADMIN')).toBe('ADMIN');
    expect(normalizeRole(null)).toBe('');

    const identityClaims = normalizeUserClaims({ id: 'u-123', role: 'customer' });
    expect(identityClaims).toEqual(
      expect.objectContaining({
        id: 'u-123',
        sub: 'u-123',
        role: 'customer',
        normalizedRole: 'CUSTOMER',
      }),
    );

    const v2Claims = normalizeUserClaims({ sub: 'u-456', role: 'DRIVER' });
    expect(v2Claims).toEqual(
      expect.objectContaining({
        id: 'u-456',
        sub: 'u-456',
        role: 'DRIVER',
        normalizedRole: 'DRIVER',
      }),
    );
  });

  test('authenticate & authorize middleware validate JWT and match roles case-insensitively', () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'unit-test-secret';

    const token = signJwt({ id: 'u-1', role: 'customer' }, 'unit-test-secret');
    const req = { headers: { authorization: `Bearer ${token}` } };
    const next = jest.fn();

    authenticate(req, {}, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual(
      expect.objectContaining({
        id: 'u-1',
        sub: 'u-1',
        role: 'customer',
        normalizedRole: 'CUSTOMER',
      }),
    );

    const authzOk = jest.fn();
    authorize('CUSTOMER', 'ADMIN')(req, {}, authzOk);
    expect(authzOk).toHaveBeenCalledWith();

    const authzLowerOk = jest.fn();
    authorize('customer')(req, {}, authzLowerOk);
    expect(authzLowerOk).toHaveBeenCalledWith();

    const authzFail = jest.fn();
    authorize('ADMIN')(req, {}, authzFail);
    expect(authzFail.mock.calls[0][0]).toEqual(
      expect.objectContaining({ statusCode: 403, code: 'AUTHORIZATION_ERROR' }),
    );
  });

  test('authenticate rejects missing, alg=none, expired, and bad-signature tokens with 401 AuthenticationError', () => {
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'unit-test-secret';

    const missingNext = jest.fn();
    authenticate({ headers: {} }, {}, missingNext);
    expect(missingNext.mock.calls[0][0]).toEqual(
      expect.objectContaining({ statusCode: 401, code: 'AUTHENTICATION_ERROR' }),
    );

    const badSigToken = signJwt({ sub: 'u-1', role: 'ADMIN' }, 'other-secret');
    const badSigNext = jest.fn();
    authenticate({ headers: { authorization: `Bearer ${badSigToken}` } }, {}, badSigNext);
    expect(badSigNext.mock.calls[0][0]).toEqual(
      expect.objectContaining({ statusCode: 401, code: 'AUTHENTICATION_ERROR' }),
    );

    const expiredToken = signJwt({ sub: 'u-1', role: 'ADMIN' }, 'unit-test-secret', {
      expiresInSec: -10,
    });
    const expiredNext = jest.fn();
    authenticate({ headers: { authorization: `Bearer ${expiredToken}` } }, {}, expiredNext);
    expect(expiredNext.mock.calls[0][0]).toEqual(
      expect.objectContaining({ statusCode: 401, code: 'AUTHENTICATION_ERROR' }),
    );

    const algNoneToken = `${toBase64Url({ alg: 'none', typ: 'JWT' })}.${toBase64Url({ sub: 'u-1', exp: 9999999999 })}.sig`;
    const algNoneNext = jest.fn();
    authenticate({ headers: { authorization: `Bearer ${algNoneToken}` } }, {}, algNoneNext);
    expect(algNoneNext.mock.calls[0][0]).toEqual(
      expect.objectContaining({ statusCode: 401, code: 'AUTHENTICATION_ERROR' }),
    );
  });
});
