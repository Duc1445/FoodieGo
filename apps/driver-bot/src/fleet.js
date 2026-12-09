// 4 logins per second = 240/min, under the gateway auth limit (400/min/IP) even with burst customer logins on top.
const START_GAP_MS = 250;
const RETRY_MS = [5000, 10000, 20000, 40000];

export class Fleet {
  // accounts: [{email,cityId}]; makeBot(account)->Bot; burst(city,count)
  constructor({ accounts, makeBot, burst = async () => {}, log = console }) {
    this.accounts = accounts;
    this.makeBot = makeBot;
    this.burst = burst;
    this.log = log;
    this.desired = {}; // city -> n requested by env/admin
    this.enabled = null; // Set of enabled city ids; null = all
    this.running = {}; // city -> Bot[]
    this.paused = {}; // city -> Bot[] (peak)
    this.queue = Promise.resolve();
    this.failures = {}; // city -> consecutive start failures
    this.retryMs = RETRY_MS;
  }

  setCount(city, n) {
    this.desired[city] = n;
    this.reconcile();
  }

  setEnabledCities(ids) {
    this.enabled = new Set(ids);
    this.reconcile();
  }

  count(city) {
    return (this.running[city] ?? []).length;
  }

  reconcile() {
    for (const city of Object.keys(this.desired)) {
      const want = this.enabled && !this.enabled.has(city) ? 0 : this.desired[city];
      const list = (this.running[city] ??= []);
      const free = this.accounts.filter(
        (a) =>
          a.cityId === city &&
          !list.some((b) => b.email === a.email) &&
          !(this.paused[city] ?? []).some((b) => b.email === a.email),
      );
      while (list.length < want && free.length) {
        const bot = this.makeBot(free.shift());
        list.push(bot);
        this.#startLater(bot, city);
      }
      while (list.length > want) this.#stop(list.pop());
    }
  }

  #startLater(bot, city) {
    this.queue = this.queue
      .then(async () => {
        if (bot.stopped) return;
        try {
          await bot.start();
          this.failures[city] = 0;
        } catch (e) {
          this.log.error?.(`bot ${bot.email} start failed: ${e.message}`);
          // A bot that never logged in must not count as running: drop it and retry with backoff.
          bot.stopped = true;
          const list = this.running[city] ?? [];
          const i = list.indexOf(bot);
          if (i >= 0) list.splice(i, 1);
          const n = (this.failures[city] = (this.failures[city] ?? 0) + 1);
          const t = setTimeout(
            () => this.reconcile(),
            this.retryMs[Math.min(n - 1, this.retryMs.length - 1)],
          );
          t.unref?.();
        }
      })
      .then(() => new Promise((r) => setTimeout(r, START_GAP_MS)));
  }

  #stop(bot) {
    bot.stopped = true;
    return bot.stop();
  }

  deadZone(city, count, seconds) {
    (this.running[city] ?? []).slice(0, count).forEach((b) => b.enterDeadZone(seconds));
  }

  async peak(city, fraction, orders = 150) {
    const list = this.running[city] ?? [];
    const n = Math.round(list.length * fraction);
    const away = list.splice(0, n);
    (this.paused[city] ??= []).push(...away);
    await Promise.all(away.map((b) => this.#stop(b)));
    return this.burst(city, orders);
  }

  peakEnd(city) {
    const back = this.paused[city] ?? [];
    this.paused[city] = [];
    for (const b of back) {
      const fresh = this.makeBot({ email: b.email, cityId: city });
      (this.running[city] ??= []).push(fresh);
      this.#startLater(fresh, city);
    }
  }
}
