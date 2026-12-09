import { quote } from '@foodiego/geo';
import { httpError } from '../../config/http-error.js';
import { getCities } from '../../config/cities.js';
import { roadRoute, surgeOf } from '../ride/ride.service.js';

/**
 * Delivery fee for a restaurant -> address trip: OSM road distance priced by city tariff
 * and the current surge. Free-delivery threshold and vouchers apply later (pricing pipeline).
 */
export async function deliveryFeeFor({ restaurant, address, redis, graphFor }) {
  const dropoff = { lat: Number(address?.latitude), lng: Number(address?.longitude) };
  if (address?.latitude == null || address?.longitude == null || Number.isNaN(dropoff.lat)) {
    throw httpError(400, 'ADDRESS_NEEDS_LOCATION', 'Please pick the delivery address on the map');
  }
  const pickup = { lat: Number(restaurant?.latitude), lng: Number(restaurant?.longitude) };
  const cities = getCities();
  const cityId = cities.cityForPoint(dropoff.lat, dropoff.lng);
  if (
    !cityId ||
    (!Number.isNaN(pickup.lat) && cities.cityForPoint(pickup.lat, pickup.lng) !== cityId)
  ) {
    throw httpError(400, 'CITY_NOT_SERVED', 'The address is outside the served area');
  }
  const from = Number.isNaN(pickup.lat)
    ? { lat: cities.get(cityId).center[0], lng: cities.get(cityId).center[1] }
    : pickup;
  const { distanceM } = roadRoute(cityId, from, dropoff, graphFor);
  const surgeMultiplier = await surgeOf(redis, cityId);
  const { fareVnd } = quote({ city: cities.get(cityId), distanceM, surge: surgeMultiplier });
  return { cityId, distanceM, deliveryFee: fareVnd, surgeMultiplier, pickup: from, dropoff };
}
