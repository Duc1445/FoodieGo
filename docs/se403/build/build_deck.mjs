// Builds the SE403 presentation from docs/se403/slides.yaml.
//   node docs/se403/build/build_deck.mjs [--out <pptx>] [--results <results.json>]
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import pptxgen from 'pptxgenjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '..', '..', '..');
const SE403 = path.join(REPO, 'docs', 'se403');
const DEFAULT_OUT = path.resolve(REPO, '..', 'FoodieGo_SE403_Presentation.pptx');
const SAMPLE_RESULTS = path.join(REPO, 'tests', 'perf', 'test', 'fixtures', 'results.sample.json');
const SKILL_DIR = process.env.PPTX_SKILL_DIR
  || 'C:/Users/TheHuy/AppData/Roaming/Claude/local-agent-mode-sessions/skills-plugin/305a147f-1932-4991-9e10-b6aa67c7a4fa/30b5e22e-1d8d-4641-9373-1e7f5c84d5a2/skills/pptx';

class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };

// ---------- validation ----------
export const LAYOUTS = ['title', 'closing', 'cards', 'table', 'diagram', 'twocol', 'screens', 'results'];
export const LIMITS = { title: 60, cards: 4, cardHead: 60, cardBody: 220, tableRows: 8, tableCols: 4, screens: 6, caption: 40 };

export function validateSlide(s) {
  const e = [];
  const at = `slide ${s?.n ?? '?'}`;
  const err = (m) => e.push(`${at}: ${m}`);
  if (!LAYOUTS.includes(s?.layout)) { err(`unknown layout "${s?.layout}"`); return e; }
  if (!s.title || typeof s.title !== 'string') err('missing title');
  else if (s.title.length > LIMITS.title) err(`title is ${s.title.length} chars (max ${LIMITS.title})`);
  const cards = (list, min = 1) => {
    if (!Array.isArray(list) || list.length < min || list.length > LIMITS.cards) return err(`needs ${min}..${LIMITS.cards} cards`);
    list.forEach((c, i) => {
      if (!c?.head || !c?.body) err(`card ${i + 1} needs head and body`);
      else if (c.head.length > LIMITS.cardHead || c.body.length > LIMITS.cardBody) err(`card ${i + 1} text too long`);
    });
  };
  const images = () => {
    const list = Array.isArray(s.image) ? s.image : s.image ? [s.image] : [];
    if (!list.length) err('missing image');
    if (list.length > LIMITS.screens) err(`more than ${LIMITS.screens} images`);
    return list;
  };
  switch (s.layout) {
    case 'title': case 'closing':
      if (!s.subtitle) err('missing subtitle');
      if (!s.names) err('missing names');
      break;
    case 'cards': cards(s.cards); break;
    case 'twocol': cards(s.cards); if (Array.isArray(s.image)) err('twocol takes one image'); images(); break;
    case 'diagram': if (Array.isArray(s.image)) err('diagram takes one image'); images(); break;
    case 'screens': if (!Array.isArray(s.image)) err('screens image must be a list'); images(); break;
    case 'table': {
      const t = s.table;
      if (!t?.header?.length || !t?.rows?.length) { err('table needs header and rows'); break; }
      if (t.header.length > LIMITS.tableCols) err(`more than ${LIMITS.tableCols} columns`);
      if (t.rows.length > LIMITS.tableRows) err(`more than ${LIMITS.tableRows} rows`);
      t.rows.forEach((r, i) => { if (r.length !== t.header.length) err(`row ${i + 1} has ${r.length} cells, header has ${t.header.length}`); });
      if (t.colw !== undefined && (!Array.isArray(t.colw) || t.colw.length !== t.header.length || t.colw.some((w) => !(w > 0)))) err('table colw needs one width (inches) per column');
      break;
    }
    case 'results': if (!/^E\d\.\.E\d$/.test(String(s.results ?? ''))) err('results must look like E1..E5'); break;
    default:
  }
  if (s.captions !== undefined) {
    const n = Array.isArray(s.image) ? s.image.length : 0;
    if (s.layout !== 'screens' || !Array.isArray(s.captions) || s.captions.length !== n) err('captions must be a list with one entry per image');
    else s.captions.forEach((c, i) => { if (!c || String(c).length > LIMITS.caption) err(`caption ${i + 1} is empty or over ${LIMITS.caption} chars`); });
  }
  if (!s.section) err('missing section');
  if (!s.notes || !String(s.notes).trim()) err('missing notes');
  return e;
}

// every image a slide names must exist (relative to docs/se403)
export function checkFigures(slides) {
  const e = [];
  for (const s of slides) {
    for (const f of [].concat(s.image ?? [])) if (!fs.existsSync(path.join(SE403, f))) e.push(`slide ${s.n}: figure not found: ${f}`);
  }
  return e;
}

// ---------- results table ----------
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const dur = (ms) => (Math.abs(ms) < 1000 ? `${fmt(ms)} ms` : `${fmt(ms / 1000, 1)} s`); // sub-second values stay in ms
const count = (n, one) => `${fmt(n)} ${Number(n) === 1 ? one : `${one}s`}`;
// keep a number, its unit and a comparison sign on one line
export const nb = (t) => String(t).replace(/(\d) (s|ms|min|km|days?|h)(?![A-Za-z])/g, '$1\u00a0$2').replace(/([≤≥<>]) (?=\d)/g, '$1\u00a0');
const ROW = {
  E1: ['E1 Position flood (QA-06)', '1,000 pings/s accepted; map p95 ≤ 2 s', (x) => {
    const st = x.steps?.[x.steps.length - 1];
    return st ? `${fmt(st.drivers)} target (${fmt(st.online)} online): ${fmt(st.acceptedPerS)} pings/s; map p95 ${dur(st.mapLatencyMs.p95)}` : null;
  }],
  E2: ['E2 Lunch peak (QA-01, QA-07)', 'Match p95 ≤ 10 s; errors < 1%', (x) =>
    `${fmt(x.orders)} orders: match p95 ${dur(x.assignedMs.p95)}; errors ${fmt(x.errorRate * 100, 1)}%`],
  E3: ['E3 Dispatcher kill (QA-03, QA-08)', 'No double assignment; reclaim ≤ 10 s; settled ≤ 60 s', (x) =>
    `${count(x.doubleAssignedOrders, 'double')}; reclaim ${dur(x.reclaimMs)}; settled ${fmt(x.settledWithinS, 1)} s`],
  E4: ['E4 Dead zone and Hue (QA-02, QA-04)', 'Replay ≤ 5 s; no code change; 0 leaks', (x) =>
    `Replay ${dur(x.replayMs)}; ${count(x.hue.codeChanges, 'code change')}; ${count(x.hue.crossCityLeaks, 'leak')}`],
  E5: ['E5 Chat failure (QA-05)', '≥ 99.9% of orders succeed', (x) =>
    `${fmt(x.successRate * 100, 2)}% of ${fmt(x.orders)} orders succeeded`],
};

export function resultsRows(results, ids) {
  return ids.map((id) => {
    const [name, target, measure] = ROW[id] ?? [id, '', () => null];
    const x = results?.[id];
    let m = null;
    try { m = x ? measure(x) : null; } catch { m = null; }
    return [name, target, m ?? 'Not run', x && m && x.met ? 'Met' : 'Not met'];
  });
}

function expandIds(spec) {
  const [a, b] = spec.split('..').map((t) => Number(t.slice(1)));
  return Array.from({ length: b - a + 1 }, (_, i) => `E${a + i}`);
}

function loadResults(explicit) {
  const cands = [];
  if (explicit) cands.push(path.resolve(explicit));
  else {
    const dir = path.join(REPO, 'tests', 'perf', 'results');
    cands.push(path.join(dir, 'results.json'));
    if (fs.existsSync(dir)) {
      const days = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse();
      for (const d of days) cands.push(path.join(dir, d, 'results.json'));
    }
  }
  for (const p of cands) {
    if (!fs.existsSync(p)) continue;
    try { return { data: JSON.parse(fs.readFileSync(p, 'utf8')), file: p, sample: false }; }
    catch (e) { fail(`bad results JSON in ${p}: ${e.message}`); }
  }
  if (explicit) fail(`results file not found: ${explicit}`);
  return { data: JSON.parse(fs.readFileSync(SAMPLE_RESULTS, 'utf8')), file: SAMPLE_RESULTS, sample: true };
}

// ---------- images ----------
function pngSize(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 1, 4) !== 'PNG') fail(`not a PNG: ${file}`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

// ---------- deck ----------
const THEME = {
  name: 'FoodieGo SE403',
  headFontFace: 'Arial',
  bodyFontFace: 'Arial',
  colors: {
    dk1: '13233A', lt1: 'F6F4EF', dk2: '4C5767', lt2: 'DFDFDD',
    accent1: 'A64D00', accent2: 'E8710A', accent3: 'F59A45', accent4: '44505F', accent5: '6B7785', accent6: 'B9C6D6',
    hlink: 'A64D00', folHlink: '6B7785',
  },
};
const CARD_FILL = 'FCFCFA';
const CARD_LINE = 'D3DAE2';
const X0 = 0.6, W = 12.13, GAP = 0.3, TOP = 1.7, BOTTOM = 6.85; // BOTTOM leaves room above the slide number

const THEME_JS = path.join(SKILL_DIR, 'scripts', 'apply_theme.js');
const needSkill = () => { if (!fs.existsSync(THEME_JS)) fail('set PPTX_SKILL_DIR to the pptx skill folder'); };

export async function buildDeck({ slides, results, out }) {
  needSkill(); // before anything is written
  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE';
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = 'FoodieGo: live delivery and rides';
  pres.author = 'Nguyễn Thế Huy, Nguyễn Văn Chinh, Nguyễn Tấn Đức';
  const C = pres.SchemeColor;

  pres.defineSlideMaster({
    title: 'CONTENT',
    background: { color: C.background1 },
    slideNumber: { x: 12.0, y: 7.0, w: 0.73, h: 0.3, fontSize: 12, color: C.text2, align: 'right', margin: 0 },
    objects: [
      { placeholder: { options: { name: 'eyebrow', type: 'body', x: X0, y: 0.4, w: W, h: 0.3, fontSize: 12, bold: true, color: C.accent1, charSpacing: 1, margin: 0, align: 'left', valign: 'top' }, text: '' } },
      { placeholder: { options: { name: 'title', type: 'title', x: X0, y: 0.75, w: W, h: 1.25, fontSize: 36, bold: true, color: C.text1, margin: 0, align: 'left', valign: 'top' }, text: '' } },
    ],
  });
  pres.defineSlideMaster({
    title: 'DARK',
    background: { color: C.text1 },
    slideNumber: { x: 12.0, y: 7.0, w: 0.73, h: 0.3, fontSize: 12, color: C.accent6, align: 'right', margin: 0 },
    objects: [
      { placeholder: { options: { name: 'eyebrow', type: 'body', x: X0, y: 1.3, w: 8.2, h: 0.3, fontSize: 12, bold: true, color: C.accent3, charSpacing: 1, margin: 0, align: 'left', valign: 'top' }, text: '' } },
      { placeholder: { options: { name: 'title', type: 'title', x: X0, y: 1.8, w: 8.2, h: 1.5, fontSize: 48, bold: true, color: C.background1, margin: 0, align: 'left', valign: 'top' }, text: '' } },
    ],
  });

  const card = (slide, name, x, y, w, h) =>
    slide.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.1, fill: { color: CARD_FILL }, line: { color: CARD_LINE, width: 1 }, objectName: name });

  const addCardText = (slide, c, x, y, w, h, headSize, bodySize, tag) => {
    card(slide, `${tag} card`, x, y, w, h);
    slide.addText([
      { text: nb(c.head), options: { fontSize: headSize, bold: true, color: C.text1, breakLine: true, paraSpaceAfter: 6 } },
      { text: nb(c.body), options: { fontSize: bodySize, color: C.text2 } },
    ], { x: x + 0.2, y: y + 0.15, w: w - 0.4, h: h - 0.3, valign: 'top', margin: 0, isTextBox: true, objectName: `${tag} text` });
  };

  // fit an image inside a box, centred, never stretched
  const fit = (slide, file, bx, by, bw, bh, name) => {
    const full = path.join(SE403, file);
    const { w, h } = pngSize(full);
    const k = Math.min(bw / w, bh / h);
    const iw = w * k, ih = h * k;
    slide.addImage({ path: full, x: bx + (bw - iw) / 2, y: by + (bh - ih) / 2, w: iw, h: ih, altText: name, objectName: name });
  };

  const tableCell = (text, o = {}) => ({
    text: nb(text),
    options: { fontSize: 14, color: C.text1, valign: 'middle', border: { type: 'solid', pt: 0.75, color: CARD_LINE }, margin: [0.04, 0.1, 0.04, 0.1], ...o },
  });
  const addTable = (slide, header, rows, y, h, colW) => {
    const fontSize = rows.length > 6 ? 14 : 16;
    const head = header.map((t) => tableCell(t, { bold: true, color: C.background1, fill: { color: C.text1 }, fontSize }));
    const body = rows.map((r) => r.map((t, ci) => tableCell(t, { fontSize, bold: ci === 0, fill: { color: CARD_FILL } })));
    slide.addTable([head, ...body], { x: X0, y, w: W, colW, rowH: Math.min(0.85, (h - 0.25) / (rows.length + 1)), objectName: 'table' });
  };

  let section = null;
  for (const s of slides) {
    if (s.section !== section) { pres.addSection({ title: s.section }); section = s.section; }
    const dark = s.layout === 'title' || s.layout === 'closing';
    const Y0 = TOP, H = BOTTOM - Y0;
    const slide = pres.addSlide({ masterName: dark ? 'DARK' : 'CONTENT', sectionTitle: s.section });
    slide.addText(s.eyebrow ?? '', { placeholder: 'eyebrow' });
    slide.addText(s.title, { placeholder: 'title' });

    if (dark) {
      slide.addText(nb(s.subtitle), { x: X0, y: 3.5, w: 8.2, h: 1.3, fontSize: 20, color: C.background2, valign: 'top', margin: 0, isTextBox: true, objectName: 'subtitle' });
      slide.addText(s.names, { x: X0, y: 5.6, w: 8.6, h: 0.4, fontSize: 16, bold: true, color: C.accent6, margin: 0, isTextBox: true, objectName: 'names' });
    } else if (s.layout === 'cards') {
      const n = s.cards.length;
      // size cards to their text, then centre the block in the content area
      const est = (c, w, hp, bp) => {
        const tw = (w - 0.4) * 72, lines = (t, pt, k) => Math.ceil((t.length * pt * k) / tw);
        return (0.3 + (lines(c.head, hp, 0.58) * hp * 1.2) / 72 + 0.1 + (lines(c.body, bp, 0.52) * bp * 1.2) / 72) * 1.12;
      };
      if (n <= 3) {
        const w = (W - GAP * (n - 1)) / n;
        const h = Math.min(H, Math.max(2.4, ...s.cards.map((c) => est(c, w, 24, 20))));
        s.cards.forEach((c, i) => addCardText(slide, c, X0 + i * (w + GAP), Y0 + (H - h) / 2, w, h, 24, 20, `card ${i + 1}`));
      } else {
        const w = (W - GAP) / 2;
        const rh = [0, 1].map((r) => Math.max(2.0, ...s.cards.slice(r * 2, r * 2 + 2).map((c) => est(c, w, 22, 18))));
        const total = rh[0] + rh[1] + GAP, top = Y0 + Math.max(0, (H - total) / 2);
        s.cards.forEach((c, i) => addCardText(slide, c, X0 + (i % 2) * (w + GAP), top + (i >= 2 ? rh[0] + GAP : 0), w, rh[Math.floor(i / 2)], 22, 18, `card ${i + 1}`));
      }
    } else if (s.layout === 'diagram') {
      // the frame hugs the picture; slide figures are drawn at 120 px per inch so they are not scaled down
      const { w: pw, h: ph } = pngSize(path.join(SE403, s.image));
      const k = Math.min((W - 0.2) / pw, (H - 0.2) / ph), fw = pw * k, fh = ph * k;
      card(slide, 'figure frame', X0 + (W - fw) / 2 - 0.1, Y0 + (H - fh) / 2 - 0.1, fw + 0.2, fh + 0.2);
      fit(slide, s.image, X0 + 0.1, Y0 + 0.1, W - 0.2, H - 0.2, s.title);
    } else if (s.layout === 'twocol') {
      const { w: iw0, h: ih0 } = pngSize(path.join(SE403, s.image));
      if (iw0 / ih0 > 2) { // wide image: full width on top, cards in a row below
        const fh = Math.min(W / (iw0 / ih0) + 0.3, H * 0.6), n2 = s.cards.length, cw2 = (W - GAP * (n2 - 1)) / n2;
        card(slide, 'figure frame', X0, Y0, W, fh);
        fit(slide, s.image, X0 + 0.15, Y0 + 0.15, W - 0.3, fh - 0.3, s.title);
        s.cards.forEach((c, i) => addCardText(slide, c, X0 + i * (cw2 + GAP), Y0 + fh + GAP, cw2, H - fh - GAP, 16, 14, `card ${i + 1}`));
        slide.addNotes(String(s.notes).trim());
        continue;
      }
      const lw = 6.9, rw = W - lw - GAP;
      card(slide, 'figure frame', X0, Y0, lw, H);
      fit(slide, s.image, X0 + 0.15, Y0 + 0.15, lw - 0.3, H - 0.3, s.title);
      const n = s.cards.length, wts = s.cards.map((c) => c.body.length + 70), tot = wts.reduce((a, b) => a + b, 0);
      let cy = Y0;
      s.cards.forEach((c, i) => {
        const ch = (H - GAP * (n - 1)) * wts[i] / tot;
        addCardText(slide, c, X0 + lw + GAP, cy, rw, ch, 16, 14, `card ${i + 1}`);
        cy += ch + GAP;
      });
    } else if (s.layout === 'screens') {
      const n = s.image.length;
      const cols = n <= 2 ? n : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols);
      const cap = s.captions ? 0.36 : 0, vgap = s.captions ? 0.15 : GAP;
      const cw = (W - GAP * (cols - 1)) / cols, ch = (H - vgap * (rows - 1)) / rows - cap;
      s.image.forEach((f, i) => {
        const inRow = Math.floor(i / cols) === rows - 1 ? n - (rows - 1) * cols : cols; // centre a short last row
        const x = X0 + ((cols - inRow) * (cw + GAP)) / 2 + (i % cols) * (cw + GAP), y = Y0 + Math.floor(i / cols) * (ch + cap + vgap);
        card(slide, `screen ${i + 1} frame`, x, y, cw, ch);
        fit(slide, f, x + 0.1, y + 0.1, cw - 0.2, ch - 0.2, `${s.title}, screen ${i + 1}`);
        if (s.captions) slide.addText(nb(s.captions[i]), { x, y: y + ch + 0.03, w: cw, h: 0.3, fontSize: 14, color: C.text2, margin: 0, align: 'left', valign: 'top', isTextBox: true, objectName: `caption ${i + 1}` });
      });
    } else if (s.layout === 'table') {
      const k = s.table.header.length;
      const colW = s.table.colw ?? (k === 2 ? [4.6, W - 4.6] : k === 3 ? [3.9, 4.1, W - 8] : [3.2, 2.9, 2.9, W - 9]);
      addTable(slide, s.table.header, s.table.rows, Y0, H, colW);
    } else if (s.layout === 'results') {
      const rows = resultsRows(results.data, expandIds(s.results));
      const table = (rows.length + 1);
      const head = ['Experiment (QA)', 'Target', 'Measured', 'Result'].map((t) => tableCell(t, { fontSize: 16, bold: true, color: C.background1, fill: { color: C.text1 } }));
      const body = rows.map((r) => r.map((t, ci) => tableCell(t, {
        bold: ci === 0 || ci === 3, fontSize: 16, fill: { color: CARD_FILL },
        color: ci === 3 ? (t === 'Met' ? C.accent1 : C.text1) : C.text1,
      })));
      slide.addTable([head, ...body], { x: X0, y: Y0, w: W, colW: [4.3, 3.5, 3.2, W - 11.0], rowH: Math.min(0.8, 4.0 / table), objectName: 'results table' });
      const meta = results.data.meta;
      slide.addText(
        results.sample
          ? 'SAMPLE DATA: the real measurement run is not in the repository yet. These values are a test fixture, not results.'
          : `Source: results.json, run ${meta?.date ?? ''}, commit ${meta?.commit ?? ''}. Every run is kept in the results file.`,
        { x: X0, y: 6.2, w: W - 1.0, h: 0.5, fontSize: 14, bold: results.sample, color: results.sample ? C.accent1 : C.text2, margin: 0, valign: 'top', isTextBox: true, objectName: 'results note' });
    }

    if (results.sample && s.layout === 'results') {
      slide.addText('SAMPLE DATA', { x: 9.6, y: 0.35, w: 3.13, h: 0.4, fontSize: 14, bold: true, color: C.background1, fill: { color: C.accent1 }, align: 'center', valign: 'middle', margin: 0, isTextBox: true, objectName: 'sample marker' });
    }
    slide.addNotes(String(s.notes).trim());
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  await pres.writeFile({ fileName: out });
  // apply_theme.js resolves jszip from NODE_PATH; point it at our node_modules (jszip is in package.json)
  process.env.NODE_PATH = path.join(here, 'node_modules');
  Module._initPaths();
  const { applyTheme } = createRequire(import.meta.url)(THEME_JS);
  await applyTheme(out, THEME);
}

// ---------- CLI ----------
async function main() {
  const argv = process.argv.slice(2);
  const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const out = path.resolve(opt('--out') ?? DEFAULT_OUT);
  const slides = yaml.loadAll(fs.readFileSync(path.join(SE403, 'slides.yaml'), 'utf8')).filter(Boolean);
  let errors = slides.flatMap(validateSlide);
  if (!errors.length) errors = checkFigures(slides);
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  needSkill();
  const results = loadResults(opt('--results'));
  if (results.sample) console.warn('warning: tests/perf/results/results.json not found; using sample fixture, marked SAMPLE DATA');
  await buildDeck({ slides, results, out });
  console.log(`wrote ${out} (${slides.length} slides)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof UserError ? e.message : `error: ${String(e?.message ?? e).split('\n')[0]}`);
    process.exit(1);
  });
}
