import { OrderStateMachine, OrderStatus } from '../modules/checkout/state/order.state.js';

describe('OrderStateMachine (7 states, decision 1A)', () => {
  const allStates = Object.values(OrderStatus);

  const validTransitions = {
    CREATED: ['SEARCHING_DRIVER', 'CANCELLED', 'FAILED'],
    SEARCHING_DRIVER: ['ASSIGNED', 'CANCELLED', 'FAILED'],
    ASSIGNED: ['PICKED_UP', 'SEARCHING_DRIVER', 'CANCELLED', 'FAILED'],
    PICKED_UP: ['DELIVERED', 'CANCELLED', 'FAILED'],
    DELIVERED: [],
    CANCELLED: [],
    FAILED: [],
  };

  it('has exactly the 7 states and no RESERVED', () => {
    expect(allStates.sort()).toEqual(Object.keys(validTransitions).sort());
    expect(OrderStatus.RESERVED).toBeUndefined();
    expect(OrderStatus.PENDING).toBeUndefined();
    expect(OrderStatus.COMPLETED).toBeUndefined();
  });

  for (const from of allStates) {
    for (const to of allStates) {
      if (from === to) continue;
      const ok = validTransitions[from].includes(to);
      it(`${from} -> ${to} is ${ok ? 'allowed' : 'denied'}`, () => {
        const m = new OrderStateMachine(from);
        if (ok) {
          expect(m.transitionTo(to)).toBe(to);
        } else {
          expect(() => m.transitionTo(to)).toThrow(
            `Invalid state transition from ${from} to ${to}`,
          );
          expect(m.state).toBe(from);
        }
      });
    }
  }

  it('CREATED -> FAILED is SYSTEM only', () => {
    expect(new OrderStateMachine('CREATED').canTransitionTo('FAILED', 'SYSTEM')).toBe(true);
    for (const role of ['CUSTOMER', 'ADMIN', 'DRIVER', 'MERCHANT']) {
      expect(new OrderStateMachine('CREATED').canTransitionTo('FAILED', role)).toBe(false);
    }
  });

  it('merchants only accept (CREATED -> SEARCHING_DRIVER) or reject (CREATED -> CANCELLED)', () => {
    for (const from of allStates) {
      for (const to of allStates) {
        const ok = from === 'CREATED' && (to === 'SEARCHING_DRIVER' || to === 'CANCELLED');
        expect(new OrderStateMachine(from).canTransitionTo(to, 'MERCHANT')).toBe(ok);
      }
    }
  });
});
