import { jest } from '@jest/globals';

const inserts = [];
const client = {
  release: jest.fn(),
  query: jest.fn(async (sql, params) => {
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ count: '0' }] };
    if (/INSERT INTO addresses/.test(sql)) {
      inserts.push(params);
      const [user_id, address, phone, is_default, latitude, longitude, city_id] = params;
      return {
        rows: [
          {
            id: 'a1',
            user_id,
            address,
            phone,
            is_default,
            latitude,
            longitude,
            city_id,
            is_active: true,
          },
        ],
      };
    }
    return { rows: [] };
  }),
};
jest.unstable_mockModule('../config/database.js', () => ({
  default: { query: jest.fn(), connect: jest.fn(async () => client), on: jest.fn() },
}));

process.env.JWT_SECRET = 'test-secret';
const app = (await import('../index.js')).default;
const { default: request } = await import('supertest');
const { signJwt } = await import('@foodiego/shared-auth');

const USER = '22222222-2222-4222-8222-222222222222';
const auth = `Bearer ${signJwt({ id: USER, role: 'customer' }, 'test-secret')}`;
const post = (body) =>
  request(app)
    .post(`/api/v1/users/${USER}/addresses`)
    .set('Authorization', auth)
    .send({ address: '1 Bach Dang', phone: '0900000000', ...body });

beforeEach(() => {
  inserts.length = 0;
});

describe('address coordinates', () => {
  test('a point in Da Nang is stored with its city and returned', async () => {
    const res = await post({ latitude: 16.06, longitude: 108.22 });
    expect(res.status).toBeLessThan(300);
    expect(inserts[0].slice(4)).toEqual([16.06, 108.22, 'danang']);
    expect(res.body.data).toMatchObject({ latitude: 16.06, longitude: 108.22, cityId: 'danang' });
  });

  test('outside every enabled city: 400 CITY_NOT_SERVED, nothing stored', async () => {
    for (const p of [
      { latitude: 21.03, longitude: 105.85 }, // Hanoi
      { latitude: 16.46, longitude: 107.59 }, // Hue is disabled
    ]) {
      const res = await post(p);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('CITY_NOT_SERVED');
    }
    expect(inserts).toEqual([]);
  });

  test('coordinates stay optional for legacy addresses', async () => {
    const res = await post({});
    expect(res.status).toBeLessThan(300);
    expect(inserts[0].slice(4)).toEqual([null, null, null]);
    expect(res.body.data).toMatchObject({ latitude: null, longitude: null, cityId: null });
  });

  test('half a point or non-numbers: 400 INVALID_LOCATION', async () => {
    expect((await post({ latitude: 16.06 })).body.code).toBe('INVALID_LOCATION');
    expect((await post({ latitude: 'x', longitude: 'y' })).status).toBe(400);
  });
});
