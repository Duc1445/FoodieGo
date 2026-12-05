import { AuthenticationError, AuthorizationError } from '@foodiego/core';
import { DEFAULT_JWT_SECRET, requireSecret } from './secret.js';
import { normalizeRole, normalizeUserClaims, signJwt, verifyJwt } from './jwt.js';

export {
  DEFAULT_JWT_SECRET,
  requireSecret,
  signJwt,
  verifyJwt,
  normalizeRole,
  normalizeUserClaims,
};

export const authenticate = (req, res, next) => {
  const authHeader = req.headers?.['authorization'];
  if (typeof authHeader !== 'string' || !authHeader) {
    return next(new AuthenticationError('No token provided'));
  }

  const parts = authHeader.split(' ');
  const token = parts.length === 2 && /^Bearer$/i.test(parts[0]) ? parts[1] : '';
  if (!token) {
    return next(new AuthenticationError('No token provided'));
  }

  let secret;
  try {
    secret = requireSecret(process.env.JWT_SECRET, DEFAULT_JWT_SECRET);
  } catch (err) {
    return next(err);
  }

  const result = verifyJwt(token, secret);
  if (!result.valid) {
    return next(new AuthenticationError('Invalid or expired token'));
  }

  req.user = normalizeUserClaims(result.claims);
  return next();
};

export const authorize =
  (...roles) =>
  (req, res, next) => {
    const allowedRoles = roles.map((role) => normalizeRole(role)).filter(Boolean);
    const userRole = normalizeRole(req.user?.role ?? req.user?.normalizedRole);
    if (!req.user || !userRole || !allowedRoles.includes(userRole)) {
      return next(new AuthorizationError('Forbidden: insufficient role'));
    }
    return next();
  };
