// ratio <= threshold -> 1; above it grows by 0.5 per unit of ratio, floor 1.25 once active, capped at max
export function surgeMultiplier({ searching, available, threshold = 1.5, max = 2.5 }) {
  if (searching <= 0) return 1;
  if (available <= 0) return max;
  const ratio = searching / available;
  if (ratio <= threshold) return 1;
  const m = 1 + (ratio - threshold) * 0.5;
  return Math.round(Math.min(max, Math.max(1.25, m)) * 100) / 100;
}
