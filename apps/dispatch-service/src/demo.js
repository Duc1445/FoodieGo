import { channels } from '@foodiego/realtime';

export const CTL_DISPATCH = 'gf:ctl:dispatch';
const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export function createDemo({ redis, cities, instance, exitFn, killDelayMs = 100 }) {
  const bots = (msg) => redis.publish(channels.ctlBots, JSON.stringify({ ...msg, ts: Date.now() }));
  const bad = (message) => ({
    status: 400,
    body: { success: false, code: 'BAD_REQUEST', message },
  });
  const known = (id) => typeof id === 'string' && !!cities.get(id);
  const actions = {
    async 'kill-dispatcher'({ instance: target }) {
      if (!['dispatch-1', 'dispatch-2'].includes(target))
        return bad('instance must be dispatch-1 or dispatch-2');
      if (target === instance) setTimeout(() => exitFn(137), killDelayMs);
      else await redis.publish(CTL_DISPATCH, JSON.stringify({ cmd: 'kill', instance: target }));
      return { status: 202, body: { data: { killing: target } } };
    },
    async 'dead-zone'({ city, count, seconds }) {
      if (!known(city) || !int(count, 1, 1000) || !int(seconds, 1, 600))
        return bad('city, count, seconds required');
      await bots({ cmd: 'dead-zone', city, count, seconds });
      return { status: 202, body: { data: { ok: true } } };
    },
    async burst({ city, count }) {
      if (!known(city) || !int(count, 1, 1000)) return bad('city, count required');
      await bots({ cmd: 'burst', city, count });
      return { status: 202, body: { data: { ok: true } } };
    },
    async peak({ city }) {
      if (!known(city)) return bad('city required');
      await bots({ cmd: 'peak', city, fraction: 0.8, orders: 150 });
      return { status: 202, body: { data: { ok: true } } };
    },
    async 'peak-end'({ city }) {
      if (!known(city)) return bad('city required');
      await bots({ cmd: 'peak-end', city });
      return { status: 202, body: { data: { ok: true } } };
    },
    async city({ id, enabled }) {
      if (!known(id) || typeof enabled !== 'boolean') return bad('id and boolean enabled required');
      cities.setEnabled(id, enabled);
      return { status: 200, body: { data: { id, enabled } } };
    },
    async bots({ city, count }) {
      if (!known(city) || !int(count, 0, 1000)) return bad('city, count required');
      await bots({ cmd: 'set-count', city, count });
      return { status: 202, body: { data: { ok: true } } };
    },
  };
  return {
    run: (action, body = {}) =>
      Object.hasOwn(actions, action)
        ? actions[action](body || {})
        : { status: 404, body: { success: false, code: 'NOT_FOUND', message: 'Unknown action' } },
    /** other instance asks us to die */
    listen(sub) {
      sub.subscribe(CTL_DISPATCH);
      sub.on('message', (ch, raw) => {
        if (ch !== CTL_DISPATCH) return;
        try {
          const m = JSON.parse(raw);
          if (m.cmd === 'kill' && m.instance === instance)
            setTimeout(() => exitFn(137), killDelayMs);
        } catch {
          /* ignore */
        }
      });
    },
  };
}
