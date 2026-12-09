// Minimal Prometheus text registry (counters + gauges with labels).
export function createMetrics() {
  const series = new Map(); // name -> {type, help, values: Map(labelStr -> n)}
  const get = (name, type, help) => {
    if (!series.has(name)) series.set(name, { type, help, values: new Map() });
    return series.get(name);
  };
  const lbl = (l = {}) => {
    const s = Object.entries(l)
      .map(([k, v]) => `${k}="${String(v).replace(/["\\]/g, '')}"`)
      .join(',');
    return s ? `{${s}}` : '';
  };
  const m = {
    inc(name, labels, by = 1, help = name) {
      const s = get(name, 'counter', help);
      const k = lbl(labels);
      s.values.set(k, (s.values.get(k) || 0) + by);
    },
    set(name, labels, v, help = name) {
      get(name, 'gauge', help).values.set(lbl(labels), v);
    },
    value(name, labels) {
      return series.get(name)?.values.get(lbl(labels)) ?? 0;
    },
    render() {
      let out = '';
      for (const [name, s] of series) {
        out += `# HELP ${name} ${s.help}\n# TYPE ${name} ${s.type}\n`;
        for (const [k, v] of s.values) out += `${name}${k} ${v}\n`;
      }
      return out;
    },
  };
  // zero-initialise so the series exist before the first event
  for (const r of ['sent', 'accepted', 'declined', 'expired'])
    m.inc('offers_total', { result: r }, 0);
  m.inc('dispatch_reclaims_total', undefined, 0);
  return m;
}
