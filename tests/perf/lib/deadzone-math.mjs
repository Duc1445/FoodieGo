// Pure helpers for E4. Planar interpolation in degrees: fine for the few hundred metres a replay covers.

/** n points evenly spaced along the polyline (the last one at its end); the last timestamp is endMs. */
export function replayBatch(route, n = 15, endMs, stepMs = 3000) {
  const seg = route.slice(1).map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]));
  const total = seg.reduce((a, b) => a + b, 0);
  const at = (d) => {
    let i = 0;
    while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i += 1; }
    const t = seg[i] ? Math.min(1, d / seg[i]) : 1;
    return { lat: route[i][0] + (route[i + 1][0] - route[i][0]) * t, lng: route[i][1] + (route[i + 1][1] - route[i][1]) * t };
  };
  return {
    pings: Array.from({ length: n }, (_, i) => ({ ...at(((i + 1) / n) * total), recordedAtMs: endMs - (n - 1 - i) * stepMs })),
  };
}

/** Items that carry a cityId other than the expected one (items without cityId do not count). */
export const countCrossCity = (items, expectedCity) => items.filter((i) => i.cityId && i.cityId !== expectedCity).length;

/** Items whose driverId is in ids (e.g. Hue drivers seen on the Da Nang channel). Counts distinct drivers. */
export const countIdLeaks = (items, ids) => new Set(items.map((i) => i.driverId).filter((d) => ids.has(d))).size;
