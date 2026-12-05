import {
  ACTOR_ROLES,
  assertTransition,
  canTransition,
  evaluateTransition,
  isOrderTimedOut,
  ORDER_STATES,
  OrderStatus,
  STATE_TIMEOUTS_MS,
  TERMINAL_STATES,
  TRANSITION_MATRIX,
} from '../index.js';
import * as subpathModule from '../src/order-status.js';

describe('@foodiego/platform-sdk unified 7-state machine (Option 1A, R1, R2)', () => {
  test('exports strictly the 7 canonical states and removes RESERVED and legacy states', () => {
    const expectedStates = [
      'CREATED',
      'SEARCHING_DRIVER',
      'ASSIGNED',
      'PICKED_UP',
      'DELIVERED',
      'CANCELLED',
      'FAILED',
    ];
    expect(Object.keys(ORDER_STATES)).toEqual(expectedStates);
    expect(OrderStatus).toBe(ORDER_STATES);
    expect(subpathModule.OrderStatus).toBe(ORDER_STATES);

    const legacyStates = [
      'RESERVED',
      'PENDING',
      'MERCHANT_ACCEPTED',
      'PREPARING',
      'READY_FOR_PICKUP',
      'DRIVER_ACCEPTED',
      'DELIVERING',
      'COMPLETED',
      'EXPIRED',
      'REFUNDED',
    ];
    for (const legacy of legacyStates) {
      expect(legacy in ORDER_STATES).toBe(false);
    }

    expect(Array.from(TERMINAL_STATES).sort()).toEqual(['CANCELLED', 'DELIVERED', 'FAILED']);
    expect(Object.keys(TRANSITION_MATRIX)).toEqual(expectedStates);
  });

  test('allows canonical happy-path transitions using order.state and order.status', () => {
    let order = {
      orderId: 'o1',
      state: ORDER_STATES.CREATED,
      createdAtMs: Date.now(),
      history: [],
    };
    order = assertTransition(
      order,
      ORDER_STATES.SEARCHING_DRIVER,
      ACTOR_ROLES.SYSTEM,
      'payment authorized',
    );
    expect(order.state).toBe(ORDER_STATES.SEARCHING_DRIVER);

    order = assertTransition(order, ORDER_STATES.ASSIGNED, ACTOR_ROLES.DRIVER, 'driver accepted');
    expect(order.state).toBe(ORDER_STATES.ASSIGNED);

    order = assertTransition(order, ORDER_STATES.PICKED_UP, ACTOR_ROLES.DRIVER, 'picked up');
    expect(order.state).toBe(ORDER_STATES.PICKED_UP);

    order = assertTransition(order, ORDER_STATES.DELIVERED, ACTOR_ROLES.DRIVER, 'delivered');
    expect(order.state).toBe(ORDER_STATES.DELIVERED);
    expect(order.history).toHaveLength(4);

    // Also supports FoodieGo DB entity shape with `status`
    const dbOrder = { id: 'o-db', status: ORDER_STATES.SEARCHING_DRIVER };
    const updatedDbOrder = assertTransition(dbOrder, ORDER_STATES.ASSIGNED, 'driver', 'accepted');
    expect(updatedDbOrder.state).toBe(ORDER_STATES.ASSIGNED);
    expect(updatedDbOrder.status).toBe(ORDER_STATES.ASSIGNED);
  });

  test('merchant acceptance starts the driver search; merchant/customer/admin may cancel a CREATED order', () => {
    const { CREATED, SEARCHING_DRIVER, CANCELLED } = ORDER_STATES;
    for (const role of [ACTOR_ROLES.MERCHANT, ACTOR_ROLES.ADMIN, ACTOR_ROLES.SYSTEM]) {
      expect(canTransition(CREATED, SEARCHING_DRIVER, role)).toBe(true);
    }
    expect(canTransition(CREATED, SEARCHING_DRIVER, ACTOR_ROLES.DRIVER)).toBe(false);
    for (const role of [ACTOR_ROLES.CUSTOMER, ACTOR_ROLES.MERCHANT, ACTOR_ROLES.ADMIN]) {
      expect(canTransition(CREATED, CANCELLED, role)).toBe(true);
    }
    // a merchant cannot cancel once a driver search has started
    expect(canTransition(SEARCHING_DRIVER, CANCELLED, ACTOR_ROLES.MERCHANT)).toBe(false);
  });

  test('R2: CREATED -> FAILED is allowed ONLY for SYSTEM', () => {
    expect(canTransition(ORDER_STATES.CREATED, ORDER_STATES.FAILED, ACTOR_ROLES.SYSTEM)).toBe(true);
    expect(canTransition(ORDER_STATES.CREATED, ORDER_STATES.FAILED, 'system')).toBe(true);

    for (const role of [
      ACTOR_ROLES.CUSTOMER,
      ACTOR_ROLES.DRIVER,
      ACTOR_ROLES.MERCHANT,
      ACTOR_ROLES.DISPATCHER,
      ACTOR_ROLES.ADMIN,
    ]) {
      const verdict = evaluateTransition(ORDER_STATES.CREATED, ORDER_STATES.FAILED, role);
      expect(verdict.allowed).toBe(false);
      expect(verdict.statusCode).toBe(403);
      expect(verdict.code).toBe('FORBIDDEN_ROLE');
    }
  });

  test('rejects unauthorized role with 403 FORBIDDEN_ROLE and invalid transition with 409 INVALID_TRANSITION', () => {
    const pickedUpOrder = { orderId: 'o2', state: ORDER_STATES.PICKED_UP };
    expect(() =>
      assertTransition(pickedUpOrder, ORDER_STATES.DELIVERED, ACTOR_ROLES.CUSTOMER, 'forged'),
    ).toThrow(expect.objectContaining({ statusCode: 403, code: 'FORBIDDEN_ROLE' }));

    const createdOrder = { orderId: 'o3', state: ORDER_STATES.CREATED };
    expect(() =>
      assertTransition(createdOrder, ORDER_STATES.DELIVERED, ACTOR_ROLES.SYSTEM),
    ).toThrow(expect.objectContaining({ statusCode: 409, code: 'INVALID_TRANSITION' }));

    for (const terminal of TERMINAL_STATES) {
      expect(canTransition(terminal, ORDER_STATES.CANCELLED, ACTOR_ROLES.SYSTEM)).toBe(false);
      expect(canTransition(terminal, ORDER_STATES.CREATED, ACTOR_ROLES.ADMIN)).toBe(false);
    }

    expect(() => assertTransition(null, ORDER_STATES.CANCELLED, ACTOR_ROLES.SYSTEM)).toThrow(
      expect.objectContaining({ statusCode: 400, code: 'INVALID_ORDER' }),
    );
  });

  test('SM-06: rejects prototype property names on TRANSITION_MATRIX with 409 INVALID_TRANSITION', () => {
    const cases = [
      ['toString', 'name', ''],
      ['constructor', 'name', ''],
      ['valueOf', 'length', ACTOR_ROLES.SYSTEM],
      ['__proto__', 'toString', ACTOR_ROLES.SYSTEM],
    ];
    for (const [from, to, role] of cases) {
      const verdict = evaluateTransition(from, to, role);
      expect(verdict.allowed).toBe(false);
      expect(verdict.statusCode).toBe(409);
      expect(verdict.code).toBe('INVALID_TRANSITION');
      expect(canTransition(from, to, role)).toBe(false);
    }
  });

  test('isOrderTimedOut enforces SLA timeouts and 120s driver offline grace window', () => {
    expect(STATE_TIMEOUTS_MS.DRIVER_OFFLINE_GRACE_MS).toBe(120_000);
    const now = 1_700_000_000_000;

    expect(
      isOrderTimedOut(
        { state: ORDER_STATES.SEARCHING_DRIVER, stateEnteredAtMs: now - 125_000 },
        now,
      ),
    ).toEqual({ timedOut: true, targetState: ORDER_STATES.FAILED, reason: 'SEARCH_TIMEOUT' });

    expect(
      isOrderTimedOut({ state: ORDER_STATES.ASSIGNED, stateEnteredAtMs: now - 905_000 }, now),
    ).toEqual({ timedOut: true, targetState: ORDER_STATES.CANCELLED, reason: 'PICKUP_TIMEOUT' });

    expect(
      isOrderTimedOut(
        { state: ORDER_STATES.PICKED_UP, stateEnteredAtMs: now - 4_000_000 },
        now,
        now - 45_000,
      ),
    ).toEqual({ timedOut: false, reason: 'WITHIN_DRIVER_OFFLINE_GRACE' });

    expect(
      isOrderTimedOut(
        { state: ORDER_STATES.PICKED_UP, stateEnteredAtMs: now - 3_700_000 },
        now,
        now - 130_000,
      ),
    ).toEqual({ timedOut: true, targetState: ORDER_STATES.FAILED, reason: 'DELIVERY_TIMEOUT' });

    expect(isOrderTimedOut({ state: ORDER_STATES.DELIVERED, stateEnteredAtMs: 0 }, now)).toEqual({
      timedOut: false,
      reason: null,
    });
  });
});
