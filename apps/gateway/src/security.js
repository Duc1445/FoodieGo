import {
  verifyJwt,
  normalizeUserClaims,
  requireSecret,
  DEFAULT_JWT_SECRET,
} from '@foodiego/shared-auth';

const SPOOFABLE = ['x-actor-role', 'x-user-id', 'x-user-role', 'x-internal-token'];
const WEAK_SECRETS = new Set([DEFAULT_JWT_SECRET, 'supersecretjwtkey', 'fallback_secret']);

export function resolveSecret(value) {
  const secret = requireSecret(value, DEFAULT_JWT_SECRET);
  if (process.env.NODE_ENV === 'production' && WEAK_SECRETS.has(secret)) {
    throw new Error('Refusing to start with default secret');
  }
  return secret;
}

const ROLES = new Set(['CUSTOMER', 'DRIVER', 'MERCHANT', 'ADMIN']);

// Single path normalizer: query stripped, lowercase, // collapsed, no trailing slash.
export const normPath = (url) =>
  String(url)
    .split('?')[0]
    .toLowerCase()
    .replace(/\/{2,}/g, '/')
    .replace(/(.)\/+$/, '$1');

// Public = no JWT needed at the gateway (downstream services still authorize themselves).
export function isPublic(method, path) {
  if (path === '/health' || path.startsWith('/api/v1/auth/') || path === '/api/v1/auth')
    return true;
  if (method === 'POST' && path === '/api/v1/payments/webhook') return true;
  return (
    ['GET', 'HEAD'].includes(method) &&
    /^\/api\/v1\/(restaurants|categories|menus|reviews)(\/|$)/.test(path)
  );
}

/** Strips client-supplied identity headers, then (for protected routes) verifies the JWT. */
export function authGuard(secret) {
  return (req, res, next) => {
    for (const h of SPOOFABLE) delete req.headers[h];
    const path = normPath(req.originalUrl);
    const header = String(req.headers.authorization || '');
    const token = /^Bearer /i.test(header) ? header.slice(7) : '';
    const v = token ? verifyJwt(token, secret) : { valid: false };
    const user = v.valid ? normalizeUserClaims(v.claims) : null;
    if (user && user.id != null && ROLES.has(user.normalizedRole)) {
      req.user = user;
      req.headers['x-user-id'] = String(user.id);
      req.headers['x-user-role'] = user.normalizedRole; // role comes only from the token
    } else if (!isPublic(req.method, path) && req.method !== 'OPTIONS') {
      return res
        .status(401)
        .json({ success: false, code: 'UNAUTHENTICATED', message: 'Invalid or missing token' });
    }
    next();
  };
}

/** Drops client-supplied actorRole from JSON bodies (already parsed by express.json). */
export function stripActorRole(req, _res, next) {
  if (req.body && typeof req.body === 'object') delete req.body.actorRole;
  next();
}

export function corsOptions(origins) {
  return {
    origin: (origin, cb) => cb(null, !origin || origins.includes(origin) ? origin || false : false),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  };
}
