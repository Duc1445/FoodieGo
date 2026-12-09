import { jest } from '@jest/globals';

jest.unstable_mockModule('../src/config/database.js', () => ({
  default: { query: jest.fn(), connect: jest.fn(), on: jest.fn() },
}));
const { CashCollectedConsumer } = await import('../src/workers/cash-collected.consumer.js');

const ORDER = '11111111-1111-4111-8111-111111111111';
const event = (over = {}) => ({
  eventId: 'e1',
  payload: { orderId: ORDER, amount: 75000, currency: 'VND', driverId: 'd1', ...over },
});

// fake `payments` table that honours ON CONFLICT (idempotency_key) DO NOTHING
function fakeDb() {
  const rows = new Map();
  return {
    rows,
    query: jest.fn(async (sql, p) => {
      expect(sql).toMatch(/INSERT INTO payments/);
      expect(sql).toMatch(/ON CONFLICT \(idempotency_key\) DO NOTHING/);
      if (!rows.has(p[3])) {
        rows.set(p[3], {
          order_id: p[0],
          amount: p[1],
          currency: p[2],
          payment_method: 'cash',
          status: 'CAPTURED',
        });
      }
      return { rowCount: 1 };
    }),
  };
}

describe('CashCollectedConsumer', () => {
  test('listens to CashCollected', () => {
    expect(new CashCollectedConsumer().getEventType()).toBe('CashCollected');
  });

  test('records a CAPTURED cash payment for the order', async () => {
    const db = fakeDb();
    await new CashCollectedConsumer().handle(event(), db);
    expect([...db.rows.values()]).toEqual([
      {
        order_id: ORDER,
        amount: 75000,
        currency: 'VND',
        payment_method: 'cash',
        status: 'CAPTURED',
      },
    ]);
  });

  test('is idempotent on orderId: a redelivery adds nothing', async () => {
    const db = fakeDb();
    const c = new CashCollectedConsumer();
    await c.handle(event(), db);
    await c.handle(event(), db);
    expect(db.rows.size).toBe(1);
    expect([...db.rows.keys()]).toEqual([`cash:${ORDER}`]);
  });
});
