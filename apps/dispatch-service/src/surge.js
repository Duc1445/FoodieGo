import { keys, channels, publish } from '@foodiego/realtime';
import { surgeMultiplier } from '@foodiego/geo';
import { listDrivers } from './snapshot.js';

export function createSurge({ redis, queue, cities, metrics, pub = publish }) {
  async function computeSurge(cityId, now = Date.now()) {
    const city = cities.get(cityId);
    const searching = (await queue.idsForCity(cityId)).length;
    const available = (await listDrivers(redis, cityId, now)).filter(
      (d) => d.status === 'AVAILABLE' && d.present,
    ).length;
    const multiplier = surgeMultiplier({
      searching,
      available,
      threshold: city?.surgeThresholdRatio,
      max: city?.surgeMax,
    });
    await redis.set(keys.surge(cityId), multiplier.toFixed(2));
    await pub(redis, channels.city(cityId), {
      type: 'SurgeUpdated',
      cityId,
      multiplier,
      searching,
      available,
    });
    metrics.set('surge_multiplier', { city: cityId }, multiplier);
    metrics.set('dispatch_queue_depth', { city: cityId }, searching);
    return { multiplier, searching, available };
  }
  return {
    computeSurge,
    async computeAll(now) {
      cities.reloadIfChanged?.();
      for (const c of cities.enabled()) await computeSurge(c.id, now);
    },
  };
}
