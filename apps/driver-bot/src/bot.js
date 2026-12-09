import { haversineM } from '@foodiego/geo';

const TICK_MS = 3000;
const ACCEPT_RATE = 0.85;

export class Bot {
  // http: {login,online,offline,ping,acceptOffer,driverStatus}; ws: (token,onMsg)=>{close()}
  constructor({ email, password = '123456', cityId, graph, http, ws, rng = Math.random }) {
    Object.assign(this, { email, password, cityId, graph, http, ws, rng });
    this.pos = null;
    this.path = []; // remaining points to walk, pos is on its first segment
    this.phase = 'idle'; // idle | pickup | dropoff
    this.order = null;
    this.deadUntil = 0;
    this.buffer = [];
    this.running = false;
  }

  async start() {
    this.running = true;
    const { token } = await this.http.login(this.email, this.password);
    if (!this.running) return;
    this.sock = this.ws(token, (m) => this.#onMessage(m));
    await this.http.online();
    this.pos = this.graph.node(this.graph.randomNode(this.rng));
    this.timer = setInterval(() => this.#tick(), TICK_MS);
  }

  async stop() {
    this.running = false;
    clearInterval(this.timer);
    clearTimeout(this.acceptTimer);
    this.sock?.close();
    this.sock = this.timer = null;
    this.phase = 'idle';
    this.order = null;
    this.path = [];
    await this.http.offline().catch(() => {});
  }

  enterDeadZone(sec) {
    this.deadUntil = Date.now() + sec * 1000;
  }

  #onMessage(m) {
    if (m.type === 'DispatchOffer' && this.phase === 'idle' && !this.acceptTimer) {
      if (this.rng() >= ACCEPT_RATE) return;
      this.acceptTimer = setTimeout(() => this.#accept(m), 2000 + this.rng() * 4000);
    } else if (m.type === 'OfferRevoked') {
      clearTimeout(this.acceptTimer);
      this.acceptTimer = null;
    } else if (
      m.type === 'OrderStatusChanged' &&
      m.orderId === this.order?.orderId &&
      !['ASSIGNED', 'PICKED_UP', 'DELIVERED'].includes(m.to)
    ) {
      // CANCELLED, FAILED or a requeue to SEARCHING_DRIVER: the order is no longer ours.
      this.#reset();
    }
  }

  #reset() {
    this.phase = 'idle';
    this.order = null;
    this.path = [];
  }

  async #accept(offer) {
    this.acceptTimer = null;
    try {
      await this.http.acceptOffer(offer.orderId);
    } catch {
      return; // lost the race or offer expired: stay idle
    }
    this.order = offer;
    this.phase = 'pickup';
    this.#routeTo(offer.pickup);
  }

  #routeTo(p) {
    const r = this.graph.route(this.pos, [p.lat, p.lng]);
    this.path = r ? [this.pos, ...r.polyline] : [];
  }

  // Walk `meters` along this.path, staying on the polyline.
  #advance(meters) {
    while (meters > 0 && this.path.length > 1) {
      const [a, b] = [this.path[0], this.path[1]];
      const seg = haversineM(a, b);
      if (seg <= meters) {
        meters -= seg;
        this.path.shift();
        this.pos = b;
      } else {
        const t = meters / seg;
        this.pos = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        this.path[0] = this.pos;
        meters = 0;
      }
    }
  }

  async #tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const prev = this.pos;
      const speedKmh = 20 + this.rng() * 15;
      if (this.path.length < 2 && this.phase === 'idle') {
        const r = this.graph.route(this.pos, this.graph.node(this.graph.randomNode(this.rng)));
        this.path = r ? [this.pos, ...r.polyline] : [];
      }
      this.#advance((speedKmh / 3.6) * (TICK_MS / 1000));
      const point = {
        lat: this.pos[0],
        lng: this.pos[1],
        speedKmh: Math.round(speedKmh),
        recordedAtMs: Date.now(),
      };
      if (prev[0] !== this.pos[0] || prev[1] !== this.pos[1]) {
        point.heading =
          Math.round(
            (Math.atan2(this.pos[1] - prev[1], this.pos[0] - prev[0]) * 180) / Math.PI + 360,
          ) % 360;
      }
      if (Date.now() < this.deadUntil) {
        this.buffer.push(point); // ponytail: unbounded only by dead-zone length (<=200 enforced below)
        if (this.buffer.length > 200) this.buffer.shift();
      } else if (this.buffer.length) {
        const pings = [...this.buffer, point];
        this.buffer = [];
        await this.http.ping({ pings }).catch(() => {});
      } else {
        await this.http.ping(point).catch(() => {});
      }
      if (this.phase !== 'idle' && this.path.length < 2) await this.#arrive();
    } finally {
      this.busy = false;
    }
  }

  async #arrive() {
    const { orderId, dropoff } = this.order;
    try {
      if (this.phase === 'pickup') {
        await this.http.driverStatus(orderId, 'PICKED_UP');
        this.phase = 'dropoff';
        this.#routeTo(dropoff);
      } else {
        await this.http.driverStatus(orderId, 'DELIVERED');
        this.phase = 'idle';
        this.order = null;
      }
    } catch (e) {
      // 403/409: the order was requeued, reassigned or cancelled under us. Retrying can never succeed.
      if (e?.status === 403 || e?.status === 409) this.#reset();
      // anything else is retried on the next tick (path stays exhausted)
    }
  }
}
