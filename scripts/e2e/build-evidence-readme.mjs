// Builds docs/e2e-evidence/<date>/README.md from the Playwright json report and the files each flow wrote.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = path.resolve(process.env.EVIDENCE_DIR || path.join(root, 'docs/e2e-evidence/2026-12-09'));
const results = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));

const byFile = {};
const walk = (suite) => {
  for (const s of suite.suites ?? []) walk(s);
  for (const spec of suite.specs ?? []) {
    const flow = path.basename(spec.file).replace(/\.spec\.ts$/, '');
    const t = spec.tests?.[0]?.results?.[0];
    byFile[flow] = { title: spec.title, status: t?.status ?? 'skipped', ms: t?.duration ?? 0, error: t?.error?.message?.split('\n').slice(0, 6).join('\n') };
  }
};
results.suites.forEach(walk);

const flows = fs.readdirSync(dir).filter((f) => /^\d\d-/.test(f) && fs.statSync(path.join(dir, f)).isDirectory()).sort();
const rel = (f, x) => `${f}/${x}`;
const MB = 1024 * 1024;
let md = `# GoFood v2 e2e evidence (${path.basename(dir)})\n\nEvery flow ran on the real stack with Playwright (video, trace and named full-page screenshots).\n\n`;
md += '| Flow | Result | Duration | Video | Trace | Screenshots |\n|---|---|---|---|---|---|\n';
const details = [];
for (const f of flows) {
  const r = byFile[f] ?? { status: 'not run', ms: 0 };
  const files = fs.readdirSync(path.join(dir, f));
  const videos = files.filter((x) => x.endsWith('.webm'));
  const traces = files.filter((x) => x.endsWith('.zip'));
  const shots = files.filter((x) => x.endsWith('.png')).sort();
  const big = videos.filter((v) => fs.statSync(path.join(dir, f, v)).size > 50 * MB);
  const vlink = videos.map((v) => (big.includes(v) ? `${v} (Release only, >50 MB)` : `[${v}](${rel(f, v)})`)).join('<br>');
  const tlink = traces.map((v) => `[${v}](${rel(f, v)})`).join('<br>');
  md += `| ${f} | ${r.status === 'passed' ? 'PASS' : r.status === 'failed' || r.status === 'timedOut' ? 'FAIL' : r.status} | ${(r.ms / 1000).toFixed(0)} s | ${vlink} | ${tlink} | ${shots.length} |\n`;
  details.push(`## ${f}\n\n${r.title ?? ''}\n\nResult: **${r.status}**\n${r.error ? `\n\`\`\`\n${r.error}\n\`\`\`\n` : ''}\n${fs.existsSync(path.join(dir, f, 'NOTES.md')) ? fs.readFileSync(path.join(dir, f, 'NOTES.md'), 'utf8') + '\n' : ''}${shots.map((s) => `- [${s}](${rel(f, s)})`).join('\n')}\n`);
}
md += `\nOpen the Playwright HTML report: \`playwright-report/index.html\`. Trace files open with \`npx playwright show-trace <trace.zip>\`.\n\n` + details.join('\n');
const notes = fs.readFileSync(path.join(root, 'scripts/e2e/evidence-notes.md'), 'utf8');
md = md.replace('\n## ' + flows[0], '\n' + notes + '\n## ' + flows[0]);
fs.writeFileSync(path.join(dir, 'README.md'), md);
console.log(`wrote ${path.join(dir, 'README.md')} for ${flows.length} flows`);
