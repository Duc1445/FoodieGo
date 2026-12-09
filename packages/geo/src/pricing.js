export function quote({ city, distanceM, surge = 1 }) {
  const km = Math.round(distanceM / 100) / 10;
  const raw = (city.baseFareVnd + Math.max(0, km - city.baseKm) * city.perKmVnd) * surge;
  return { fareVnd: Math.round(raw / 1000) * 1000, km };
}
