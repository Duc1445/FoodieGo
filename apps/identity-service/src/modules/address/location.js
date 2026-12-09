import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCities } from '@foodiego/geo';

// apps/identity-service/src/modules/address -> repo root is five levels up
const DEFAULT_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../config/cities.json',
);
let registry = null;
const cities = () => {
  if (!registry) registry = loadCities(process.env.CITIES_FILE || DEFAULT_FILE);
  else registry.reloadIfChanged();
  return registry;
};

/**
 * Coordinates are optional (legacy addresses). When given, both must be numbers and inside an
 * enabled city: returns {latitude, longitude, cityId}, or {error:{code,message}} for a 400.
 */
export function resolveLocation({ latitude, longitude }) {
  if (latitude == null && longitude == null)
    return { latitude: null, longitude: null, cityId: null };
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (latitude == null || longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return {
      error: { code: 'INVALID_LOCATION', message: 'latitude and longitude must both be numbers' },
    };
  }
  const cityId = cities().cityForPoint(lat, lng);
  if (!cityId) {
    return {
      error: { code: 'CITY_NOT_SERVED', message: 'This location is outside the served cities' },
    };
  }
  return { latitude: lat, longitude: lng, cityId };
}
