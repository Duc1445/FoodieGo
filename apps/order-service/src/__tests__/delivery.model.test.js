import { jest } from '@jest/globals';

jest.unstable_mockModule('../config/database.js', () => {
  return {
    default: {
      query: jest.fn(),
    },
  };
});

const pool = (await import('../config/database.js')).default;
const { findByOrderId, updateStatus, createAssigned } =
  await import('../modules/delivery/repositories/delivery.repository.js');

describe('Delivery Model', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('findByOrderId - should return delivery', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: '1' }] });
    const res = await findByOrderId('order-1');
    expect(res).toEqual({ id: '1' });
  });

  it('findByOrderId - should return null if not found', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    const res = await findByOrderId('order-1');
    expect(res).toBeNull();
  });

  it('updateStatus - should return updated row', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: '1' }] });
    const res = await updateStatus('1', 'delivering');
    expect(res).toEqual({ id: '1' });
  });

  it('createAssigned - updates the row, inserts when there is none', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: '1', status: 'accepted' }] });
    expect(await createAssigned('o1', 'driver-1')).toEqual({ id: '1', status: 'accepted' });
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ id: '2' }] });
    expect(await createAssigned('o2', 'driver-1')).toEqual({ id: '2' });
  });
});
