// In-memory stand-ins for the order persistence layer, shared by the dispatch/driver/admin tests.
import { jest } from '@jest/globals';

export const orders = new Map();
export const deliveries = new Map(); // orderId -> { driver_id, status }

export const ORDER = '11111111-1111-4111-8111-111111111111';
export const USER = '22222222-2222-4222-8222-222222222222';
export const DRIVER = '33333333-3333-4333-8333-333333333333';
export const OTHER_DRIVER = '44444444-4444-4444-8444-444444444444';

export const seed = (over = {}) =>
  orders.set(ORDER, {
    id: ORDER,
    user_id: USER,
    restaurant_id: 'r1',
    status: 'SEARCHING_DRIVER',
    service_type: 'FOOD',
    city_id: 'danang',
    pickup_lat: '16.06',
    pickup_lng: '108.22',
    dropoff_lat: '16.07',
    dropoff_lng: '108.23',
    total: '75000.00',
    delivery_fee: '20000.00',
    payment_method: 'cash',
    payment_status: 'COD_PENDING',
    inventory_status: 'RESERVED',
    dispatch_fencing_token: 0,
    driver_id: null,
    stuck: false,
    ...over,
  });

export const orderRepositoryModule = {
  OrderRepository: class {
    async findByIdForUpdate(_t, id) {
      const o = orders.get(id);
      return o ? { ...o } : null;
    }
    async setFact(_t, id, column, value) {
      orders.get(id)[column] = value;
    }
    async markMerchantAccepted() {}
    async setDispatch(_t, id, { driverId, fencingToken, stuck, searchStarted }) {
      const o = orders.get(id);
      if (driverId !== undefined) o.driver_id = driverId;
      if (fencingToken != null) o.dispatch_fencing_token = fencingToken;
      if (stuck !== undefined) o.stuck = stuck;
      if (searchStarted) o.search_started_at = 'now';
    }
    async findSearching() {
      return [...orders.values()]
        .filter((o) => o.status === 'SEARCHING_DRIVER')
        .map((o) => ({ orderId: o.id, cityId: o.city_id, serviceType: o.service_type }));
    }
    async findOrderDetailById(id) {
      const o = orders.get(id);
      return o
        ? {
            id: o.id,
            userId: o.user_id,
            status: o.status,
            driverId: o.driver_id,
            stuck: o.stuck,
            serviceType: o.service_type,
          }
        : null;
    }
  },
};

export const checkoutRepositoryModule = {
  CheckoutRepository: class {
    async updateOrderStatus(id, status) {
      orders.get(id).status = status;
    }
  },
};

export const deliveryRepositoryModule = {
  createAssigned: async (orderId, driverId) =>
    deliveries.set(orderId, { driver_id: driverId, status: 'accepted' }),
  removeByOrder: async (orderId) => deliveries.delete(orderId),
  setStatusByOrder: async (orderId, status) => {
    if (deliveries.has(orderId)) deliveries.get(orderId).status = status;
  },
};

/** pg-client look-alike that records outbox events. */
export function makeTrx() {
  const emitted = [];
  return {
    emitted,
    release: jest.fn(),
    query: jest.fn(async (sql, params) => {
      if (/INSERT INTO outbox_events/.test(sql)) {
        emitted.push({ type: params[0], payload: JSON.parse(params[4]) });
      }
      if (/SELECT user_id FROM orders/.test(sql)) return { rows: [{ user_id: USER }] };
      return { rows: [] };
    }),
  };
}
export const types = (t) => t.emitted.map((e) => e.type);
