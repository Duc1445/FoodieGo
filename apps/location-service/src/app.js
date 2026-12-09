import express from 'express';
import { authJwt, keys } from '@foodiego/realtime';
import { loadRoadGraph } from '@foodiego/geo';
import { ingestPoint, MAX_BATCH } from './ingest.js';

const err = (res, s, code, message) => res.status(s).json({ success: false, code, message });
const latlng = (s) => {
  const [a, b] = String(s || '')
    .split(',')
    .map(Number);
  return Number.isFinite(a) && Number.isFinite(b) && String(s).split(',').length === 2
    ? [a, b]
    : null;
};

export function createApp({ redis, pg, cities, now = Date.now, roads = loadRoadGraph }) {
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  const pings = { accepted: 0, dropped: 0, rate_limited: 0 };
  const ctx = { redis, pg, cities, now };
  const driver = authJwt(['driver']);

  app.get('/health', (_q, res) => res.json({ status: 'ok' }));
  app.get('/metrics', async (_q, res) => {
    let out = '# TYPE location_pings_total counter\n';
    for (const [k, v] of Object.entries(pings)) out += `location_pings_total{result="${k}"} ${v}\n`;
    out += '# TYPE drivers_online gauge\n';
    for (const c of cities.list()) {
      const ids = await redis.zrange(keys.geo(c.id), 0, -1);
      let n = 0;
      for (const id of ids) if ((await redis.hget(keys.drv(id), 'online')) === '1') n++;
      out += `drivers_online{city="${c.id}"} ${n}\n`;
    }
    res.type('text/plain; version=0.0.4').send(out);
  });

  app.post('/api/v1/location/ping', driver, async (req, res) => {
    const id = req.user.id;
    const sec = Math.floor(now() / 1000);
    const k = keys.rlLoc(id, sec);
    const n = await redis.incr(k);
    if (n === 1) await redis.expire(k, 2);
    if (n > 2) {
      pings.rate_limited++;
      return err(res, 429, 'RATE_LIMITED', 'Max 2 pings per second');
    }
    const list = Array.isArray(req.body?.pings) ? req.body.pings : [req.body];
    if (list.length > MAX_BATCH) return err(res, 400, 'BATCH_TOO_LARGE', `Max ${MAX_BATCH} points`);
    cities.reloadIfChanged();
    list.sort((a, b) => (Number(a?.recordedAtMs) || 0) - (Number(b?.recordedAtMs) || 0)); // oldest first
    let accepted = 0,
      dropped = 0;
    for (const p of list) {
      const r = await ingestPoint(ctx, id, p);
      r === 'accepted' ? accepted++ : dropped++;
    }
    pings.accepted += accepted;
    pings.dropped += dropped;
    res.status(202).json({ accepted, dropped });
  });

  const toggle = (online) => async (req, res) => {
    const id = req.user.id;
    const h = await redis.hgetall(keys.drv(id));
    const upd = { online: online ? 1 : 0 };
    if (!h.orderId) upd.status = online ? 'AVAILABLE' : 'OFFLINE';
    await redis.hset(keys.drv(id), upd);
    // A driver who was offline may legitimately reappear elsewhere: forget the last fix so the
    // 120 km/h plausibility check does not reject the first ping as a teleport.
    if (online && !h.orderId && h.online !== '1') await redis.hset(keys.drv(id), { ts: 0 });
    res.json({ status: upd.status || h.status });
  };
  app.post('/api/v1/location/online', driver, toggle(true));
  app.post('/api/v1/location/offline', driver, toggle(false));
  app.get('/api/v1/location/me', driver, async (req, res) =>
    res.json(await redis.hgetall(keys.drv(req.user.id))),
  );

  app.get('/api/v1/location/route', authJwt(['driver', 'customer']), (req, res) => {
    const from = latlng(req.query.from),
      to = latlng(req.query.to);
    if (!from || !to) return err(res, 400, 'BAD_REQUEST', 'from and to must be lat,lng');
    const city = cities.cityForPoint(...from);
    if (!city || city !== cities.cityForPoint(...to))
      return err(res, 400, 'CITY_NOT_SERVED', 'Points not in one enabled city');
    const r = roads(city).route(from, to);
    if (!r) return err(res, 404, 'NO_ROUTE', 'No route');
    res.json({ polyline: r.polyline, distanceM: r.distanceM });
  });
  return app;
}
