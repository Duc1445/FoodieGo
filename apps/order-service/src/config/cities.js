import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCities } from '@foodiego/geo';

// src/config -> repo root is four levels up (apps/order-service/src/config)
const DEFAULT_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../config/cities.json',
);

let registry = null;

/** City registry from CITIES_FILE; re-reads the file when the demo toggles a city. */
export function getCities() {
  if (!registry) registry = loadCities(process.env.CITIES_FILE || DEFAULT_FILE);
  else registry.reloadIfChanged();
  return registry;
}
