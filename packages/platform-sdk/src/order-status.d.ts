export declare const ORDER_STATES: {
  readonly CREATED: 'CREATED';
  readonly SEARCHING_DRIVER: 'SEARCHING_DRIVER';
  readonly ASSIGNED: 'ASSIGNED';
  readonly PICKED_UP: 'PICKED_UP';
  readonly DELIVERED: 'DELIVERED';
  readonly CANCELLED: 'CANCELLED';
  readonly FAILED: 'FAILED';
};

export declare const OrderStatus: typeof ORDER_STATES;
export type OrderStatus = typeof ORDER_STATES[keyof typeof ORDER_STATES];

export declare const TERMINAL_STATES: Set<OrderStatus>;

export declare const STATE_TIMEOUTS_MS: {
  readonly SEARCHING_DRIVER: 120000;
  readonly ASSIGNED: 900000;
  readonly PICKED_UP: 3600000;
  readonly DRIVER_OFFLINE_GRACE_MS: 120000;
};

export declare const ACTOR_ROLES: {
  readonly CUSTOMER: 'CUSTOMER';
  readonly DRIVER: 'DRIVER';
  readonly MERCHANT: 'MERCHANT';
  readonly DISPATCHER: 'DISPATCHER';
  readonly SYSTEM: 'SYSTEM';
  readonly ADMIN: 'ADMIN';
};

export type ActorRole = typeof ACTOR_ROLES[keyof typeof ACTOR_ROLES];

export declare const TRANSITION_MATRIX: Readonly<
  Record<OrderStatus, Readonly<Partial<Record<OrderStatus, readonly ActorRole[]>>>>
>;

export interface TransitionVerdict {
  allowed: boolean;
  statusCode: 200 | 403 | 409;
  code: 'OK' | 'FORBIDDEN_ROLE' | 'INVALID_TRANSITION';
  message: string;
}

export interface TransitionHistoryEntry {
  from: OrderStatus;
  to: OrderStatus;
  actorRole: string;
  reason: string | null;
  atMs: number;
}

export interface OrderStateLike {
  state?: OrderStatus;
  status?: OrderStatus;
  stateEnteredAtMs?: number;
  updatedAtMs?: number;
  createdAtMs?: number;
  updatedAt?: string | Date;
  createdAt?: string | Date;
  failureReason?: string | null;
  history?: TransitionHistoryEntry[];
  [key: string]: unknown;
}

export interface TimeoutResult {
  timedOut: boolean;
  targetState?: OrderStatus;
  reason: string | null;
}

export declare function evaluateTransition(
  from: OrderStatus | string,
  to: OrderStatus | string,
  actorRole: ActorRole | string
): TransitionVerdict;

export declare function canTransition(
  from: OrderStatus | string,
  to: OrderStatus | string,
  actorRole: ActorRole | string
): boolean;

export declare function assertTransition<T extends OrderStateLike>(
  order: T,
  to: OrderStatus,
  actorRole: ActorRole | string,
  reason?: string
): T & {
  state: OrderStatus;
  stateEnteredAtMs: number;
  updatedAtMs: number;
  failureReason: string | null;
  history: TransitionHistoryEntry[];
};

export declare function isOrderTimedOut(
  order: OrderStateLike | null | undefined,
  nowMs?: number,
  driverLastHeartbeatMs?: number | null
): TimeoutResult;
