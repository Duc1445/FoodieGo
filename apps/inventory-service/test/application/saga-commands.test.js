import { jest } from '@jest/globals';
import { InventoryService } from '../../src/application/InventoryService.js';
import { Stock } from '../../src/domain/Stock.js';

// In-memory repository + db so the saga commands can be exercised without Postgres.
function setup(stockQty = { A: 5, B: 1 }) {
  const stock = new Map(
    Object.entries(stockQty).map(([k, v]) => [k, { total: v, reserved: 0, version: 1 }]),
  );
  const reservations = new Map(); // orderId -> {id, status, items}
  const outbox = [];
  let seq = 0;
  const repo = {
    async findReservationByOrderId(orderId) {
      const r = reservations.get(orderId);
      return r ? { reservation_id: r.id, status: r.status } : null;
    },
    async getStockBySku(sku) {
      const s = stock.get(sku);
      return (
        s &&
        new Stock({
          stockItemId: sku,
          totalQuantity: s.total,
          reservedQuantity: s.reserved,
          version: s.version,
        })
      );
    },
    async updateStock(st) {
      Object.assign(stock.get(st.stockItemId), {
        total: st.totalQuantity,
        reserved: st.reservedQuantity,
      });
    },
    async createReservation(r) {
      r.reservationId = `res-${++seq}`;
      reservations.set(r.orderId, { id: r.reservationId, status: r.status, items: r.items });
    },
    async createTombstone(orderId, status) {
      const id = `res-${++seq}`;
      reservations.set(orderId, { id, status, items: [] });
      return id;
    },
    async getReservationItems(id) {
      const r = [...reservations.values()].find((x) => x.id === id);
      return r.items.map((i) => ({ stock_item_id: i.sku, quantity: i.quantity }));
    },
    async updateReservationStatus(id, status) {
      [...reservations.values()].find((x) => x.id === id).status = status;
    },
    async saveOutboxEvent(e) {
      outbox.push({ type: e.eventType, ...e.payload });
    },
  };
  const client = { query: jest.fn(async () => ({ rows: [] })), release: jest.fn() };
  const svc = new InventoryService({ connect: async () => client });
  svc.repo = repo;
  return { svc, stock, reservations, outbox };
}
const reserve = (svc, orderId, items) => svc.handleReserveCommand({ orderId, items }, 'c', 't');

describe('inventory saga commands (R3, R5, R6)', () => {
  test('ReserveInventoryCommand reserves all-or-nothing and emits InventoryReserved', async () => {
    const { svc, stock, outbox } = setup();
    await reserve(svc, 'o1', [
      { sku: 'A', qty: 2 },
      { sku: 'B', qty: 1 },
    ]);
    expect(outbox).toEqual([expect.objectContaining({ type: 'InventoryReserved', orderId: 'o1' })]);
    expect(stock.get('A').reserved).toBe(2);
    expect(stock.get('B').reserved).toBe(1);
  });

  test('insufficient stock -> ReservationFailed, nothing reserved, outcome replayed on duplicates', async () => {
    const { svc, outbox } = setup();
    await reserve(svc, 'o2', [
      { sku: 'A', qty: 1 },
      { sku: 'B', qty: 2 },
    ]);
    expect(outbox[0]).toMatchObject({ type: 'ReservationFailed', reason: 'INSUFFICIENT_STOCK:B' });
    await reserve(svc, 'o2', [{ sku: 'A', qty: 1 }]); // redelivery with different items still replays the failure
    expect(outbox[1].type).toBe('ReservationFailed');
  });

  test('unknown SKU and invalid quantity are business failures (ACKed, not retried)', async () => {
    const { svc, outbox } = setup();
    await reserve(svc, 'o3', [{ sku: 'ZZZ', qty: 1 }]);
    await reserve(svc, 'o4', [{ sku: 'A', qty: 0 }]);
    expect(outbox.map((e) => e.reason)).toEqual(['STOCK_NOT_FOUND:ZZZ', 'INVALID_ITEMS']);
  });

  test('duplicate Reserve is idempotent: stock decremented once, InventoryReserved replayed', async () => {
    const { svc, stock, outbox } = setup();
    await reserve(svc, 'o5', [{ sku: 'A', qty: 2 }]);
    await reserve(svc, 'o5', [{ sku: 'A', qty: 2 }]);
    expect(stock.get('A').reserved).toBe(2);
    expect(outbox.map((e) => e.type)).toEqual(['InventoryReserved', 'InventoryReserved']);
  });

  test('ReleaseInventoryCommand restores stock once and always answers InventoryReleased', async () => {
    const { svc, stock, outbox } = setup();
    await reserve(svc, 'o6', [{ sku: 'A', qty: 3 }]);
    const release = () =>
      svc.handleReleaseCommand({ orderId: 'o6', reason: 'CANCELLED' }, 'c', 't');
    await release();
    await release();
    expect(stock.get('A').reserved).toBe(0);
    expect(outbox.filter((e) => e.type === 'InventoryReleased')).toHaveLength(2);
  });

  test('release before reserve leaves a tombstone: the late Reserve is refused', async () => {
    const { svc, stock, outbox } = setup();
    await svc.handleReleaseCommand({ orderId: 'o7' }, 'c', 't');
    await reserve(svc, 'o7', [{ sku: 'A', qty: 1 }]);
    expect(outbox.map((e) => e.type)).toEqual(['InventoryReleased', 'ReservationFailed']);
    expect(stock.get('A').reserved).toBe(0);
  });

  test('a reservation outlives the 30 minute limit the restaurant has to accept', async () => {
    const { svc, outbox } = setup();
    await reserve(svc, 'o9', [{ sku: 'A', qty: 1 }]);
    const minutes = (new Date(outbox[0].expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(30);
  });

  test('legacy {menuItemId, quantity} items are accepted and duplicates merged', async () => {
    const { svc, stock } = setup();
    await reserve(svc, 'o8', [
      { menuItemId: 'A', quantity: 1 },
      { sku: 'A', qty: 2 },
    ]);
    expect(stock.get('A').reserved).toBe(3);
  });
});

describe('ConfirmInventoryCommand (the restaurant accepted the order)', () => {
  const confirm = (svc, orderId) => svc.handleConfirmCommand({ orderId }, 'c', 't');
  const release = (svc, orderId) => svc.handleReleaseCommand({ orderId }, 'c', 't');

  test('sold portions leave the stock for good, and only once', async () => {
    const { svc, stock, reservations } = setup();
    await reserve(svc, 'c1', [{ sku: 'A', qty: 2 }]);
    await confirm(svc, 'c1');
    await confirm(svc, 'c1'); // redelivery
    expect(stock.get('A')).toMatchObject({ total: 3, reserved: 0 });
    expect(reservations.get('c1').status).toBe('CONFIRMED');
  });

  test('releasing a confirmed order puts the portions back once', async () => {
    const { svc, stock, reservations } = setup();
    await reserve(svc, 'c2', [{ sku: 'A', qty: 2 }]);
    await confirm(svc, 'c2');
    await release(svc, 'c2');
    await release(svc, 'c2');
    expect(stock.get('A')).toMatchObject({ total: 5, reserved: 0 });
    expect(reservations.get('c2').status).toBe('RELEASED');
  });

  test('a confirm that arrives after the reservation expired takes the portions again', async () => {
    const { svc, stock, reservations } = setup();
    await reserve(svc, 'c3', [{ sku: 'A', qty: 2 }]);
    reservations.get('c3').status = 'EXPIRED'; // what the expiration worker does
    stock.get('A').reserved = 0;
    await confirm(svc, 'c3');
    expect(stock.get('A')).toMatchObject({ total: 3, reserved: 0 });
    expect(reservations.get('c3').status).toBe('CONFIRMED');
  });

  test('a confirm after a release, or for an unknown order, changes nothing', async () => {
    const { svc, stock, reservations } = setup();
    await reserve(svc, 'c4', [{ sku: 'A', qty: 2 }]);
    await release(svc, 'c4');
    await confirm(svc, 'c4');
    await confirm(svc, 'never-reserved');
    expect(stock.get('A')).toMatchObject({ total: 5, reserved: 0 });
    expect(reservations.get('c4').status).toBe('RELEASED');
  });

  test('a repeated Reserve on a confirmed order replays InventoryReserved', async () => {
    const { svc, stock, outbox } = setup();
    await reserve(svc, 'c5', [{ sku: 'A', qty: 2 }]);
    await confirm(svc, 'c5');
    await reserve(svc, 'c5', [{ sku: 'A', qty: 2 }]);
    expect(outbox.map((e) => e.type)).toEqual(['InventoryReserved', 'InventoryReserved']);
    expect(stock.get('A')).toMatchObject({ total: 3, reserved: 0 });
  });
});
