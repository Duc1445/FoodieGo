import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { haversineM } from './haversine.js';

export const DATA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');
const CELL = 0.005;
const cache = new Map();

class MinHeap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
  push(k, v) {
    const a = this.a;
    a.push([k, v]);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a,
      top = a[0],
      last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let m = i;
        const l = 2 * i + 1,
          r = l + 1;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top[1];
  }
}

class RoadGraph {
  constructor({ nodes, edges }) {
    this.nodes = nodes;
    this.adj = nodes.map(() => []);
    for (const [a, b, m] of edges) {
      this.adj[a].push([b, m]);
      this.adj[b].push([a, m]);
    }
    this.grid = new Map();
    nodes.forEach(([la, ln], i) => {
      const k = this.#key(la, ln);
      (this.grid.get(k) ?? this.grid.set(k, []).get(k)).push(i);
    });
  }
  #key(la, ln) {
    return Math.floor(la / CELL) + ',' + Math.floor(ln / CELL);
  }
  get size() {
    return this.nodes.length;
  }
  node(i) {
    return this.nodes[i];
  }
  randomNode(rng = Math.random) {
    return Math.floor(rng() * this.nodes.length);
  }
  nearestNode(lat, lng) {
    const cx = Math.floor(lat / CELL),
      cy = Math.floor(lng / CELL);
    let best = -1,
      bd = Infinity;
    // expand rings until a hit is found, then one more ring to be exact
    for (let r = 0, found = -1; r < 4000; r++) {
      for (let x = cx - r; x <= cx + r; x++)
        for (let y = cy - r; y <= cy + r; y++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
          for (const i of this.grid.get(x + ',' + y) ?? []) {
            const d = haversineM([lat, lng], this.nodes[i]);
            if (d < bd) {
              bd = d;
              best = i;
            }
          }
        }
      if (best >= 0 && found < 0) found = r;
      if (found >= 0 && r > found) break;
    }
    return best;
  }
  route(from, to) {
    const s = this.nearestNode(...from),
      t = this.nearestNode(...to);
    if (s < 0 || t < 0) return null;
    const g = new Map([[s, 0]]),
      prev = new Map(),
      done = new Set(),
      h = new MinHeap();
    h.push(haversineM(this.nodes[s], this.nodes[t]), s);
    while (h.size) {
      const u = h.pop();
      if (done.has(u)) continue;
      if (u === t) break;
      done.add(u);
      for (const [v, m] of this.adj[u]) {
        const ng = g.get(u) + m;
        if (ng < (g.get(v) ?? Infinity)) {
          g.set(v, ng);
          prev.set(v, u);
          h.push(ng + haversineM(this.nodes[v], this.nodes[t]), v);
        }
      }
    }
    if (!g.has(t)) return null;
    const polyline = [];
    for (let v = t; v !== undefined; v = prev.get(v)) polyline.push(this.nodes[v]);
    return { polyline: polyline.reverse(), distanceM: Math.round(g.get(t)) };
  }
}

export function loadRoadGraph(cityId, dataDir = DATA_DIR) {
  const key = dataDir + '|' + cityId;
  if (!cache.has(key)) {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(dataDir, `roads-${cityId}.json.gz`)));
    cache.set(key, new RoadGraph(JSON.parse(raw)));
  }
  return cache.get(key);
}
