// Bot fleet control: the driver-bot containers subscribe to channels.ctlBots (apps/driver-bot/src/index.js).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import { channels } from '../../../packages/realtime/src/index.js';
import { snapshot } from '../../e2e/helpers/live.mjs';

export async function setFleet(perContainer, city = 'danang') {
  const r = createClient({ url: process.env.REDIS_URL || 'redis://:redis123@localhost:6379' });
  await r.connect();
  try {
    await r.publish(channels.ctlBots, JSON.stringify({ cmd: 'set-count', city, count: perContainer }));
  } finally {
    await r.quit();
  }
}

/**
 * Wait until >= 98% of n drivers show as not OFFLINE on the admin snapshot. On timeout it returns the count reached
 * (a saturated stack that cannot bring n drivers online is a measurement, not a script error); callers record it.
 */
export async function waitOnline(adminTok, n, timeoutMs, city = 'danang') {
  const need = Math.floor(n * 0.98);
  const deadline = Date.now() + timeoutMs;
  let online = 0;
  while (Date.now() < deadline) {
    // a saturated gateway can drop one snapshot request (status 0): keep polling instead of aborting the run
    try { online = (await snapshot(adminTok, city)).drivers.filter((d) => d.status !== 'OFFLINE').length; } catch { /* retry */ }
    if (online >= need) return online;
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log(`waitOnline: only ${online}/${n} drivers online after ${timeoutMs} ms, continuing`);
  return online;
}

/**
 * `pnpm demo:reset` TRUNCATEs users, so afterwards the perf drivers must be seeded again and the load
 * containers restarted (their bots hold logins of deleted users). Brings no bots online: call setFleet after.
 */
export function resetAndReseed({ count = 3000, containers = 10, probes = 20 } = {}) {
  const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const sh = (cmd, args) => execFileSync(cmd, args, { cwd: repo, stdio: 'ignore', shell: process.platform === 'win32' });
  sh('pnpm', ['demo:reset']);
  sh('node', ['tests/perf/seed-drivers.mjs', '--count', String(count), '--containers', String(containers), '--probes', String(probes)]);
  const names = Array.from({ length: containers }, (_, i) => `load-${String(i + 1).padStart(2, '0')}`);
  sh('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'tests/perf/docker-compose.perf.yml', 'restart', ...names]);
}

export const redisUrl = () => process.env.REDIS_URL || 'redis://:redis123@localhost:6379';

/** Publish any message on the bot control channel, e.g. {cmd:'peak',city,fraction,orders} (apps/driver-bot/src/index.js). */
export async function ctlBots(msg) {
  const r = createClient({ url: redisUrl() });
  await r.connect();
  try { await r.publish(channels.ctlBots, JSON.stringify(msg)); } finally { await r.quit(); }
}
