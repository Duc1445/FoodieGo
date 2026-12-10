// Usage: node tests/perf/run.mjs [--dry] E1 [E2 ...]
// Experiments load by convention: tests/perf/experiments/e<n>-*.mjs exporting plan(ctx) and run(ctx).
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const ids = args.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase());
if (!ids.length || ids.some((i) => !/^E\d+$/.test(i))) {
  console.error('usage: node tests/perf/run.mjs [--dry] E1 [E2 ...]');
  process.exit(2);
}

const expDir = join(here, 'experiments');
const fileFor = (id) => readdirSync(expDir).find((f) => new RegExp(`^${id.toLowerCase()}-.*\.mjs$`).test(f));
const load = (id) => { const f = fileFor(id); return f ? import(pathToFileURL(join(expDir, f)).href) : null; };

if (dry) {
  for (const id of ids) {
    const mod = await load(id);
    if (!mod) { console.log(`${id}: not implemented yet`); continue; }
    const p = mod.plan({});
    console.log(`${id} plan:`);
    for (const s of p.steps ?? []) console.log(`  ${s.drivers} drivers, ${s.perContainer} per container, ${s.durationS} s`);
    if (!p.steps) console.log(JSON.stringify(p));
  }
  process.exit(0);
}

const sh = (cmd, a) => { try { return execFileSync(cmd, a, { cwd: repo, encoding: 'utf8' }).trim(); } catch { return 'unknown'; } };
const { adminToken } = await import('../e2e/helpers/live.mjs');
const { assertCleanStart, restartGateway } = await import('./lib/collect.mjs');
const { gatewayRestartChange, mergeConfigChanges } = await import('./lib/collect.mjs');

const date = new Date().toISOString().slice(0, 10);
const dayDir = join(here, 'results', date);
const runsDir = join(dayDir, 'runs');
mkdirSync(runsDir, { recursive: true });
const resultsFile = join(dayDir, 'results.json');

const adminTok = await adminToken();

let current = null;
const save = (exp, outcome, extra = {}) => {
  const iso = new Date().toISOString().replace(/[:.]/g, '-');
  const file = `${iso}-${exp}.json`;
  writeFileSync(join(runsDir, file), JSON.stringify({ experiment: exp, outcome, endedAt: new Date().toISOString(), ...extra }, null, 2));
};
process.on('SIGINT', () => { if (current) save(current, 'aborted'); process.exit(130); });

for (const id of ids) {
  const mod = await load(id);
  if (!mod) { console.log(`${id}: not implemented yet`); continue; }
  current = id;
  const configChanges = [];
  try {
    await assertCleanStart(adminTok); // before EACH experiment
    await restartGateway(); // fresh limiter state and counters for each experiment
    configChanges.push(gatewayRestartChange(id));
    save(id, 'completed', { configChanges, result: await mod.run({ adminTok, log: console.log }) });
  } catch (err) {
    console.error(`${id} failed:`, err);
    save(id, 'script-error', { configChanges, error: String(err?.stack || err) });
  }
  current = null;
}

// Merge: newest completed run of each experiment -> results.json; every run listed in meta.
const runs = readdirSync(runsDir).filter((f) => f.endsWith('.json')).sort()
  .map((file) => ({ file, ...JSON.parse(readFileSync(join(runsDir, file), 'utf8')) }));
const prev = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')).meta : {};
const out = {
  meta: {
    date,
    commit: sh('git', ['rev-parse', '--short', 'HEAD']),
    machine: {
      cpu: os.cpus()[0]?.model, threads: os.cpus().length, ramGb: Math.round(os.totalmem() / 2 ** 30),
      os: `${os.type()} ${os.release()}`, dockerVersion: sh('docker', ['--version']), node: process.version,
    },
    configChanges: mergeConfigChanges(prev.configChanges, runs), // hand-added entries {key, from, to, reason} are kept
    runs: runs.map(({ file, experiment, outcome }) => ({ file, experiment, outcome })),
  },
};
for (const r of runs) if (r.outcome === 'completed') out[r.experiment] = r.result; // sorted by time: newest wins
writeFileSync(resultsFile, JSON.stringify(out, null, 2));
console.log(`wrote ${resultsFile}`);
