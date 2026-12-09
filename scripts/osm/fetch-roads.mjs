// usage: node scripts/osm/fetch-roads.mjs <cityId>
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineM } from '../../packages/geo/src/haversine.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const id = process.argv[2];
const city = JSON.parse(fs.readFileSync(path.join(root, 'config/cities.json'), 'utf8')).find((c) => c.id === id);
if (!city) throw new Error(`unknown city ${id}`);
const [s, n, w, e] = city.bbox;
const hw = 'trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|trunk_link|primary_link|secondary_link|tertiary_link';
const q = `[out:json][timeout:180];way["highway"~"^(${hw})$"](${s},${w},${n},${e});(._;>;);out;`;

async function overpass() {
  const urls = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
  for (const url of urls) {
    for (let t = 0; t < 2; t++) {
      try {
        const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q),
          headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(240000) });
        if (r.ok) { const j = await r.json(); if (j.elements?.length) return j; console.error(url, JSON.stringify(j).slice(0, 200)); break; }
        console.error(url, r.status);
        if (r.status !== 429 && r.status !== 504) break;
        await new Promise((f) => setTimeout(f, 10000));
      } catch (err) { console.error(url, err.message); }
    }
  }
  throw new Error('overpass failed');
}

const res = await overpass();
if (!res.elements?.length) throw new Error("no elements: " + JSON.stringify(res).slice(0, 300));
const { elements } = res;
const pos = new Map();
const ways = [];
// keep only nodes inside bbox and outside the city's exclude boxes (sea strips the bbox covers)
const inBox = ([la, ln], [a, b, c, d]) => la >= a && la <= b && ln >= c && ln <= d;
for (const el of elements) {
  if (el.type === 'node') {
    const p = [el.lat, el.lon];
    if (inBox(p, city.bbox) && !(city.exclude ?? []).some((x) => inBox(p, x))) pos.set(el.id, p);
  }
  else if (el.type === 'way') ways.push(el.nodes);
}
// adjacency: osm id -> Map(osm id -> meters)
const adj = new Map();
const link = (a, b, m) => {
  if (!adj.has(a)) adj.set(a, new Map());
  const x = adj.get(a);
  if (!x.has(b) || x.get(b) > m) x.set(b, m);
};
for (const ns of ways) {
  for (let i = 1; i < ns.length; i++) {
    const a = ns[i - 1], b = ns[i];
    if (a === b || !pos.has(a) || !pos.has(b)) continue;
    const m = haversineM(pos.get(a), pos.get(b));
    link(a, b, m); link(b, a, m);
  }
}
// largest connected component
const seen = new Set();
let best = [];
for (const start of adj.keys()) {
  if (seen.has(start)) continue;
  const comp = [start]; seen.add(start);
  for (let i = 0; i < comp.length; i++)
    for (const nb of adj.get(comp[i]).keys()) if (!seen.has(nb)) { seen.add(nb); comp.push(nb); }
  if (comp.length > best.length) best = comp;
}
const keep = new Set(best);
// contract degree-2 nodes (keeps geometry error small: only drop pure pass-through nodes)
for (const v of best) {
  const nb = adj.get(v);
  if (nb.size !== 2) continue;
  const [[a, ma], [b, mb]] = [...nb];
  if (a === b || adj.get(a).has(b)) continue;
  adj.get(a).delete(v); adj.get(b).delete(v);
  adj.get(a).set(b, ma + mb); adj.get(b).set(a, ma + mb);
  adj.delete(v); keep.delete(v);
}
const idx = new Map();
const nodes = [];
for (const v of keep) { idx.set(v, nodes.length); nodes.push(pos.get(v).map((x) => +x.toFixed(6))); }
const edges = [];
for (const v of keep) for (const [u, m] of adj.get(v)) if (v < u) edges.push([idx.get(v), idx.get(u), Math.round(m)]);

const out = path.join(root, 'packages/geo/data', `roads-${id}.json.gz`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zlib.gzipSync(JSON.stringify({ nodes, edges })));
console.log(id, 'nodes', nodes.length, 'edges', edges.length, 'bytes', fs.statSync(out).size);
