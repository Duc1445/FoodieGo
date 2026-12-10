export const emailOf = (i) => `perf-dn-${String(i).padStart(4, '0')}@sim.foodiego.vn`;

export function stepPerContainer(totalDrivers, { containers, probes }) {
  const per = (totalDrivers - probes) / containers;
  if (!Number.isInteger(per) || per <= 0) {
    throw new Error(`${totalDrivers} drivers - ${probes} probes does not split evenly over ${containers} containers`);
  }
  return per;
}

export function planSlices({ count, containers, probes }) {
  const per = stepPerContainer(count, { containers, probes });
  const emails = Array.from({ length: count }, (_, i) => emailOf(i + 1));
  const slices = Array.from({ length: containers }, (_, c) => emails.slice(c * per, (c + 1) * per));
  return { slices, probes: emails.slice(count - probes) };
}
