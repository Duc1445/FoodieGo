import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createRedis } from '@foodiego/realtime';
import { loadCities } from '@foodiego/geo';
import { createApp } from './app.js';
import { purgeOldTrail } from './trail.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cities = loadCities(process.env.CITIES_FILE || path.join(root, 'config/cities.json'));
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const purge = () =>
  purgeOldTrail(pool).catch((e) => console.error('trail purge failed', e.message));
purge();
setInterval(purge, 24 * 3600 * 1000).unref();

createApp({ redis: createRedis(), pg: pool, cities }).listen(process.env.PORT || 3007, () =>
  console.log('location-service listening'),
);
