import fs from 'node:fs';

export function loadCities(file) {
  let cities = [];
  let mtime = 0;
  const read = () => {
    mtime = fs.statSync(file).mtimeMs;
    cities = JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  read();
  const inBox = (c, lat, lng) =>
    lat >= c.bbox[0] && lat <= c.bbox[1] && lng >= c.bbox[2] && lng <= c.bbox[3];
  return {
    get: (id) => cities.find((c) => c.id === id),
    list: () => cities,
    enabled: () => cities.filter((c) => c.enabled),
    reloadIfChanged() {
      if (fs.statSync(file).mtimeMs === mtime) return false;
      read();
      return true;
    },
    cityForPoint: (lat, lng) => cities.find((c) => c.enabled && inBox(c, lat, lng))?.id ?? null,
    isInCity(id, lat, lng) {
      const c = cities.find((x) => x.id === id);
      return !!c && inBox(c, lat, lng);
    },
    setEnabled(id, enabled) {
      const c = cities.find((x) => x.id === id);
      if (!c) throw new Error(`unknown city ${id}`);
      c.enabled = !!enabled;
      fs.writeFileSync(file, JSON.stringify(cities, null, 2) + '\n');
      mtime = fs.statSync(file).mtimeMs;
    },
  };
}
