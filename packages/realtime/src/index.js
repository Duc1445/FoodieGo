import crypto from 'node:crypto';
import Redis from 'ioredis';
import jwt from 'jsonwebtoken';

export const createRedis = (url = process.env.REDIS_URL || 'redis://:redis123@redis:6379') =>
  new Redis(url, { maxRetriesPerRequest: null });

const P = 'gf:';
export const keys = {
  geo: (city) => `${P}geo:${city}`,
  drv: (id) => `${P}drv:${id}`,
  fencing: `${P}fencing`,
  lockOrder: (id) => `${P}lock:order:${id}`,
  lockDrv: (id) => `${P}lock:drv:${id}`,
  dispatchPending: `${P}dispatch:pending`,
  dispatchLeases: `${P}dispatch:leases`,
  job: (id) => `${P}job:${id}`,
  offer: (orderId) => `${P}offer:${orderId}`,
  offerDrv: (driverId) => `${P}offer:drv:${driverId}`,
  surge: (city) => `${P}surge:${city}`,
  quote: (id) => `${P}quote:${id}`,
  dispatchHb: (instance) => `${P}dispatch:hb:${instance}`,
  trailLast: (driverId) => `${P}trail:last:${driverId}`,
  rlLoc: (driverId, sec) => `${P}rl:loc:${driverId}:${sec}`,
};

export const channels = {
  city: (id) => `${P}rt:city:${id}`,
  driver: (id) => `${P}rt:driver:${id}`,
  order: (id) => `${P}rt:order:${id}`,
  ctlBots: `${P}ctl:bots`,
};

export async function publish(redis, channel, msg) {
  await redis.publish(channel, JSON.stringify({ ...msg, ts: Date.now() }));
}

const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();

export function verifyInternalToken(req) {
  const given = req.headers?.['x-internal-token'];
  if (typeof given !== 'string') return false;
  const token = process.env.INTERNAL_SERVICE_TOKEN || 'dev-only-internal-token';
  return crypto.timingSafeEqual(digest(given), digest(token));
}

export function authJwt(requiredRoles = []) {
  return (req, res, next) => {
    const m = /^Bearer (.+)$/.exec(req.headers?.authorization || '');
    if (!m)
      return res
        .status(401)
        .json({ success: false, code: 'UNAUTHORIZED', message: 'Missing token' });
    let user;
    try {
      user = jwt.verify(m[1], process.env.JWT_SECRET || 'supersecretjwtkey');
    } catch {
      return res
        .status(401)
        .json({ success: false, code: 'UNAUTHORIZED', message: 'Invalid token' });
    }
    if (requiredRoles.length && !requiredRoles.includes(String(user.role).toLowerCase())) {
      return res
        .status(403)
        .json({ success: false, code: 'FORBIDDEN', message: 'Insufficient role' });
    }
    req.user = user;
    return next();
  };
}
