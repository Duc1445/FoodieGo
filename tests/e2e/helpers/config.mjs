import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

export const CONFIG = {
  GATEWAY_URL: (process.env.GATEWAY_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  WEB_URL: (process.env.WEB_URL || process.env.WEB_BASE_URL || 'http://localhost:8080').replace(/\/+$/, ''),
  ORDER_METRICS_URL: (process.env.ORDER_METRICS_URL || process.env.ORDER_SERVICE_URL || 'http://localhost:3003').replace(/\/+$/, ''),
  CHAT_URL: (process.env.CHAT_URL || process.env.CHAT_SERVICE_URL || 'http://localhost:3006').replace(/\/+$/, ''),
  PAYMENT_URL: (process.env.PAYMENT_URL || 'http://localhost:3005').replace(/\/+$/, ''),
  INVENTORY_URL: (process.env.INVENTORY_URL || 'http://localhost:3004').replace(/\/+$/, ''),
  LOCATION_URL: (process.env.LOCATION_URL || 'http://localhost:3007').replace(/\/+$/, ''),
  DISPATCH_URL: (process.env.DISPATCH_URL || 'http://localhost:3008').replace(/\/+$/, ''),
  REALTIME_URL: (process.env.REALTIME_URL || 'ws://localhost:3009').replace(/\/+$/, ''),
  JWT_SECRET: process.env.JWT_SECRET || 'supersecretjwtkey',
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'mock-secret',
  INTERNAL_SERVICE_TOKEN: process.env.INTERNAL_SERVICE_TOKEN || 'dev-only-internal-token',
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || 'http://localhost:8080',
  DISALLOWED_ORIGIN: process.env.DISALLOWED_ORIGIN || 'http://evil.example',
  DEMO_PASSWORD: process.env.DEMO_PASSWORD || '123456',
  COMPOSE_PROJECT_DIR: REPO_ROOT,
};

export const ACCOUNTS = {
  admin: {
    id: '00000000-0000-4000-0000-000000000001',
    email: 'admin@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'admin',
  },
  customer1: {
    id: '00000000-0000-4000-1111-000000000001',
    addressId: '00000000-0000-4000-111a-000000000001',
    email: 'customer1@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'customer',
  },
  customer2: {
    id: '00000000-0000-4000-1111-000000000002',
    addressId: '00000000-0000-4000-111a-000000000002',
    email: 'customer2@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'customer',
  },
  merchant1: {
    id: '00000000-0000-4000-2222-000000000001',
    restaurantId: '00000000-0000-4000-4444-000000000001',
    email: 'merchant1@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'merchant',
  },
  merchant2: {
    id: '00000000-0000-4000-2222-000000000002',
    restaurantId: '00000000-0000-4000-4444-000000000002',
    email: 'merchant2@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'merchant',
  },
  driver1: {
    id: '00000000-0000-4000-3333-000000000001',
    email: 'driver1@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'driver',
  },
  driver2: {
    id: '00000000-0000-4000-3333-000000000002',
    email: 'driver2@foodiego.com',
    password: CONFIG.DEMO_PASSWORD,
    role: 'driver',
  },
};

// Human-driver accounts (driver3 is seeded by migration 012, not in ACCOUNTS above).
ACCOUNTS.driver3 = {
  id: '00000000-0000-4000-3333-000000000003',
  email: 'driver3@foodiego.com',
  password: CONFIG.DEMO_PASSWORD,
  role: 'driver',
};

export const SEEDED_IDS = {
  RESTAURANT_1: '00000000-0000-4000-4444-000000000001',
  RESTAURANT_2: '00000000-0000-4000-4444-000000000002',
  MENU_ITEM_1: '00000000-0000-4000-6666-000000000001',
  MENU_ITEM_2: '00000000-0000-4000-6666-000000000002',
};

export const CANONICAL_STATES = [
  'CREATED',
  'SEARCHING_DRIVER',
  'ASSIGNED',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED',
  'FAILED',
];

export const LEGACY_STATES = [
  'PENDING',
  'RESERVED',
  'MERCHANT_ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'READY',
  'DELIVERING',
  'COMPLETED',
  'EXPIRED',
  'PAID',
];

export const COMPOSE_SERVICES = {
  chat: 'chat-review-service',
  payment: 'payment-service',
  inventory: 'inventory-service',
  order: 'order-service',
  gateway: 'gateway',
  web: 'web',
};
