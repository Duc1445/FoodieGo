const rank = (sorted, p) => sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];

export function percentiles(values) {
  if (!values.length) return { n: 0, p50: null, p95: null, p99: null, max: null };
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, p50: rank(s, 50), p95: rank(s, 95), p99: rank(s, 99), max: s[s.length - 1] };
}

export function summarizeStatuses(codes) {
  const r = { ok2xx: 0, r429: 0, r4xx: 0, r5xx: 0, other: 0, total: codes.length };
  for (const c of codes) {
    if (c >= 200 && c < 300) r.ok2xx++;
    else if (c === 429) r.r429++;
    else if (c >= 400 && c < 500) r.r4xx++;
    else if (c >= 500 && c < 600) r.r5xx++;
    else r.other++;
  }
  return r;
}
