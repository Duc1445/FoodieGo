export const ORDER_STATES = Object.freeze({
  CREATED: 'CREATED',
  SEARCHING_DRIVER: 'SEARCHING_DRIVER',
  ASSIGNED: 'ASSIGNED',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  FAILED: 'FAILED',
});

export const OrderStatus = ORDER_STATES;

export const TERMINAL_STATES = new Set([
  ORDER_STATES.DELIVERED,
  ORDER_STATES.CANCELLED,
  ORDER_STATES.FAILED,
]);

export const STATE_TIMEOUTS_MS = Object.freeze({
  SEARCHING_DRIVER: 120_000,
  ASSIGNED: 900_000,
  PICKED_UP: 3_600_000,
  DRIVER_OFFLINE_GRACE_MS: 120_000,
});

export const ACTOR_ROLES = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  DRIVER: 'DRIVER',
  MERCHANT: 'MERCHANT',
  DISPATCHER: 'DISPATCHER',
  SYSTEM: 'SYSTEM',
  ADMIN: 'ADMIN',
});

/**
 * Allowed state transitions and authorized actor roles per transition edge.
 */
export const TRANSITION_MATRIX = Object.freeze({
  [ORDER_STATES.CREATED]: Object.freeze({
    // Driver search starts when the restaurant accepts (MERCHANT) - ADMIN/SYSTEM can force it.
    [ORDER_STATES.SEARCHING_DRIVER]: Object.freeze([
      ACTOR_ROLES.MERCHANT,
      ACTOR_ROLES.ADMIN,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.DISPATCHER,
      ACTOR_ROLES.CUSTOMER,
    ]),
    [ORDER_STATES.CANCELLED]: Object.freeze([
      ACTOR_ROLES.CUSTOMER,
      ACTOR_ROLES.MERCHANT,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.ADMIN,
    ]),
    [ORDER_STATES.FAILED]: Object.freeze([ACTOR_ROLES.SYSTEM]),
  }),
  [ORDER_STATES.SEARCHING_DRIVER]: Object.freeze({
    [ORDER_STATES.ASSIGNED]: Object.freeze([
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.DISPATCHER,
      ACTOR_ROLES.DRIVER,
    ]),
    [ORDER_STATES.CANCELLED]: Object.freeze([
      ACTOR_ROLES.CUSTOMER,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.ADMIN,
    ]),
    [ORDER_STATES.FAILED]: Object.freeze([ACTOR_ROLES.SYSTEM, ACTOR_ROLES.DISPATCHER]),
  }),
  [ORDER_STATES.ASSIGNED]: Object.freeze({
    [ORDER_STATES.PICKED_UP]: Object.freeze([
      ACTOR_ROLES.DRIVER,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.ADMIN,
    ]),
    [ORDER_STATES.SEARCHING_DRIVER]: Object.freeze([
      ACTOR_ROLES.DRIVER,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.DISPATCHER,
    ]),
    [ORDER_STATES.CANCELLED]: Object.freeze([
      ACTOR_ROLES.CUSTOMER,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.ADMIN,
    ]),
    [ORDER_STATES.FAILED]: Object.freeze([ACTOR_ROLES.SYSTEM, ACTOR_ROLES.ADMIN]),
  }),
  [ORDER_STATES.PICKED_UP]: Object.freeze({
    [ORDER_STATES.DELIVERED]: Object.freeze([
      ACTOR_ROLES.DRIVER,
      ACTOR_ROLES.SYSTEM,
      ACTOR_ROLES.ADMIN,
    ]),
    [ORDER_STATES.CANCELLED]: Object.freeze([ACTOR_ROLES.ADMIN, ACTOR_ROLES.SYSTEM]),
    [ORDER_STATES.FAILED]: Object.freeze([ACTOR_ROLES.SYSTEM, ACTOR_ROLES.ADMIN]),
  }),
  [ORDER_STATES.DELIVERED]: Object.freeze({}),
  [ORDER_STATES.CANCELLED]: Object.freeze({}),
  [ORDER_STATES.FAILED]: Object.freeze({}),
});

export function evaluateTransition(from, to, actorRole) {
  const normalizedRole = typeof actorRole === 'string' ? actorRole.trim().toUpperCase() : '';
  const hasFrom = Object.prototype.hasOwnProperty.call(TRANSITION_MATRIX, from);
  const fromEdges = hasFrom ? TRANSITION_MATRIX[from] : null;
  if (!fromEdges || !Object.prototype.hasOwnProperty.call(fromEdges, to)) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'INVALID_TRANSITION',
      message: `Transition from ${from} to ${to} is not permitted`,
    };
  }

  const allowedRoles = fromEdges[to];
  if (!allowedRoles.includes(normalizedRole)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      message: `Role '${actorRole || 'UNKNOWN'}' is forbidden from transitioning ${from} -> ${to}`,
    };
  }

  return { allowed: true, statusCode: 200, code: 'OK', message: 'Transition allowed' };
}

export function canTransition(from, to, actorRole) {
  return evaluateTransition(from, to, actorRole).allowed;
}

export function assertTransition(order, to, actorRole, reason = '') {
  const currentState = order?.state ?? order?.status;
  if (!order || !currentState) {
    const err = new Error('Order state is missing');
    err.statusCode = 400;
    err.code = 'INVALID_ORDER';
    throw err;
  }

  const verdict = evaluateTransition(currentState, to, actorRole);
  if (!verdict.allowed) {
    const err = new Error(verdict.message);
    err.statusCode = verdict.statusCode;
    err.code = verdict.code;
    throw err;
  }

  const nowMs = Date.now();
  const historyEntry = {
    from: currentState,
    to,
    actorRole: String(actorRole).trim().toUpperCase(),
    reason: reason || null,
    atMs: nowMs,
  };

  return {
    ...order,
    state: to,
    ...(order.status !== undefined ? { status: to } : {}),
    stateEnteredAtMs: nowMs,
    updatedAtMs: nowMs,
    failureReason:
      to === ORDER_STATES.FAILED || to === ORDER_STATES.CANCELLED
        ? reason || order.failureReason || null
        : order.failureReason || null,
    history: [...(order.history || []), historyEntry],
  };
}

/**
 * Evaluates whether an active order has exceeded its SLA timeout, honoring DRIVER_OFFLINE_GRACE_MS.
 */
export function isOrderTimedOut(order, nowMs = Date.now(), driverLastHeartbeatMs = null) {
  const currentState = order?.state ?? order?.status;
  if (!order || !currentState || TERMINAL_STATES.has(currentState)) {
    return { timedOut: false, reason: null };
  }

  const parsedUpdatedAt = order.updatedAt ? Date.parse(order.updatedAt) : NaN;
  const parsedCreatedAt = order.createdAt ? Date.parse(order.createdAt) : NaN;
  const enteredAt =
    order.stateEnteredAtMs ||
    order.updatedAtMs ||
    order.createdAtMs ||
    (!Number.isNaN(parsedUpdatedAt) ? parsedUpdatedAt : null) ||
    (!Number.isNaN(parsedCreatedAt) ? parsedCreatedAt : null) ||
    nowMs;
  const elapsedMs = nowMs - enteredAt;

  if (
    currentState === ORDER_STATES.SEARCHING_DRIVER &&
    elapsedMs > STATE_TIMEOUTS_MS.SEARCHING_DRIVER
  ) {
    return { timedOut: true, targetState: ORDER_STATES.FAILED, reason: 'SEARCH_TIMEOUT' };
  }
  if (currentState === ORDER_STATES.ASSIGNED && elapsedMs > STATE_TIMEOUTS_MS.ASSIGNED) {
    return { timedOut: true, targetState: ORDER_STATES.CANCELLED, reason: 'PICKUP_TIMEOUT' };
  }
  if (currentState === ORDER_STATES.PICKED_UP) {
    if (driverLastHeartbeatMs !== null && driverLastHeartbeatMs !== undefined) {
      const offlineDurationMs = nowMs - driverLastHeartbeatMs;
      if (offlineDurationMs <= STATE_TIMEOUTS_MS.DRIVER_OFFLINE_GRACE_MS) {
        return { timedOut: false, reason: 'WITHIN_DRIVER_OFFLINE_GRACE' };
      }
    }
    if (elapsedMs > STATE_TIMEOUTS_MS.PICKED_UP) {
      return { timedOut: true, targetState: ORDER_STATES.FAILED, reason: 'DELIVERY_TIMEOUT' };
    }
  }

  return { timedOut: false, reason: null };
}
