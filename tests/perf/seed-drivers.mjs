// Seeds perf-dn-NNNN drivers and writes out/drivers-NN.json + out/probes.json.
// Remove them with `pnpm demo:reset`. Flags: --count --containers --probes --no-db
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { planSlices } from './lib/plan.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > -1 ? Number(process.argv[i + 1]) : d;
};
const count = arg('count', 3000);
const containers = arg('containers', 10);
const probes = arg('probes', 20);

const { slices, probes: probeEmails } = planSlices({ count, containers, probes });
const out = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(out, { recursive: true });
slices.forEach((s, i) => {
  const body = { drivers: s.map((email) => ({ email, cityId: 'danang' })), customers: [] };
  writeFileSync(join(out, `drivers-${String(i + 1).padStart(2, '0')}.json`), JSON.stringify(body, null, 2));
});
writeFileSync(join(out, 'probes.json'), JSON.stringify(probeEmails, null, 2));
console.log(`wrote ${containers} slices and probes.json to ${out}`);

if (!process.argv.includes('--no-db')) {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://foodiego:foodiego123@localhost:5432/foodiego',
  });
  try {
    const { rows } = await pool.query(`SELECT password FROM users WHERE email = 'bot-dn-001@sim.foodiego.vn'`);
    if (!rows.length) throw new Error('bot-dn-001 not found: run pnpm demo:seed first');
    const emails = [...slices.flat(), ...probeEmails];
    const res = await pool.query(
      `INSERT INTO users (id, email, password, full_name, role, approval_status, vehicle_type, vehicle_plate, is_simulated)
       SELECT gen_random_uuid(), e, $2, 'Perf Driver ' || substr(e, 9, 4), 'driver', 'APPROVED', 'motorbike',
              'PERF-' || substr(e, 9, 4), true
       FROM unnest($1::text[]) AS e
       ON CONFLICT (email) DO NOTHING`,
      [emails, rows[0].password],
    );
    console.log(`inserted ${res.rowCount} of ${emails.length} drivers (rest already existed)`);
  } finally {
    await pool.end();
  }
}
