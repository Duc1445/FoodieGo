import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import RedisMock from 'ioredis-mock';
import { loadCities } from '@foodiego/geo';
import { createApp } from '../src/app.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const tok = (id, role = 'driver') =>
  jwt.sign({ id, role }, process.env.JWT_SECRET || 'supersecretjwtkey');

export async function setup(t0 = 1_700_000_000_000) {
  const redis = new RedisMock();
  await redis.flushall();
  const published = [];
  const orig = redis.publish.bind(redis);
  redis.publish = (c, m) => (published.push([c, JSON.parse(m)]), orig(c, m));
  // ioredis-mock has no GEO commands: record GEOADD and keep membership in a plain zset
  const geoCalls = [];
  redis.geoadd = async (k, lng, lat, id) => (
    geoCalls.push([k, lng, lat, id]),
    redis.zadd(k, 0, id)
  );
  const queries = [];
  const pg = { query: async (sql, args) => (queries.push([sql, args]), { rows: [] }) };
  const clock = { t: t0 };
  const cities = loadCities(path.join(root, 'config/cities.json'));
  const app = createApp({ redis, pg, cities, now: () => clock.t });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, token = tok('d1')) => {
    const r = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return {
    redis,
    geoCalls,
    published,
    queries,
    clock,
    call,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
