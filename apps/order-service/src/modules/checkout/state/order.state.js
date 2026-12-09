import { OrderStatus, evaluateTransition } from '@foodiego/platform-sdk';

export { OrderStatus };

/**
 * 7-state order machine (CREATED -> SEARCHING_DRIVER -> ASSIGNED -> PICKED_UP -> DELIVERED / CANCELLED / FAILED).
 * The edge table and role permissions live in @foodiego/platform-sdk (TRANSITION_MATRIX).
 * Without an actor role only the edge is checked.
 */
export class OrderStateMachine {
  constructor(initialState = OrderStatus.CREATED) {
    this.state = initialState;
  }

  verdict(nextState, role = null) {
    if (role) return evaluateTransition(this.state, nextState, role);
    // Edge-only check: ask as every role until one passes.
    for (const r of ['SYSTEM', 'ADMIN', 'CUSTOMER', 'DRIVER', 'DISPATCHER']) {
      const v = evaluateTransition(this.state, nextState, r);
      if (v.allowed) return v;
    }
    return evaluateTransition(this.state, nextState, 'SYSTEM');
  }

  canTransitionTo(nextState, role = null) {
    return this.verdict(nextState, role).allowed;
  }

  transitionTo(nextState, role = null) {
    const v = this.verdict(nextState, role);
    if (!v.allowed) {
      const err = new Error(
        v.code === 'INVALID_TRANSITION'
          ? `Invalid state transition from ${this.state} to ${nextState}`
          : v.message,
      );
      err.code = v.code;
      throw err;
    }
    this.state = nextState;
    return this.state;
  }
}

export const isCash = (m) => ['cod', 'cash'].includes(String(m || '').toLowerCase());
