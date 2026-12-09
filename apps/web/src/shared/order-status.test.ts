import { describe, it, expect } from 'vitest';
import { getStatusColor, canCustomerCancel, canMerchantAccept, customerStatusLabel, nextDriverStatus, isTerminalStatus, ORDER_STATUS_COLORS } from './order-status';
import { ORDER_STATES } from '@foodiego/platform-sdk/src/order-status';

describe('order status mapping', () => {
  it('has a colour for every v2 status and a fallback for old ones', () => {
    for (const s of Object.values(ORDER_STATES)) expect(ORDER_STATUS_COLORS[s]).toBeTruthy();
    expect(getStatusColor('PREPARING')).toContain('gray');
  });
  it('customer can cancel only CREATED', () => {
    expect(Object.values(ORDER_STATES).filter((s) => canCustomerCancel(s))).toEqual(['CREATED']);
  });
  it('cancel/accept blocked once merchantAcceptedAt is set', () => {
    expect(canCustomerCancel('CREATED', '2026-01-01T00:00:00Z')).toBe(false);
    expect(canMerchantAccept('CREATED', null)).toBe(true);
    expect(canMerchantAccept('CREATED', null, 'AUTHORIZED')).toBe(true);
    expect(canMerchantAccept('CREATED', null, 'COD_PENDING')).toBe(true); // cash orders are acceptable immediately
    expect(canMerchantAccept('CREATED', null, 'PENDING')).toBe(false);
    expect(canMerchantAccept('SEARCHING_DRIVER', null)).toBe(false);
    expect(canCustomerCancel('SEARCHING_DRIVER', null)).toBe(false);
    expect(canMerchantAccept('CREATED', 'x')).toBe(false);
    expect(canMerchantAccept('ASSIGNED', null)).toBe(false);
  });
  it('driver steps ASSIGNED -> PICKED_UP -> DELIVERED', () => {
    expect(nextDriverStatus('ASSIGNED')).toBe('picked_up');
    expect(nextDriverStatus('PICKED_UP')).toBe('delivered');
    expect(nextDriverStatus('DELIVERED')).toBeNull();
    expect(nextDriverStatus('SEARCHING_DRIVER')).toBeNull();
  });
  it('terminal states', () => {
    expect(['DELIVERED', 'CANCELLED', 'FAILED'].every(isTerminalStatus)).toBe(true);
    expect(isTerminalStatus('ASSIGNED')).toBe(false);
  });
  it('customer labels', () => {
    expect(customerStatusLabel('CREATED', 'AUTHORIZED')).toBe('Chờ nhà hàng xác nhận');
    expect(customerStatusLabel('CREATED', 'PENDING')).toBe('Đang thanh toán');
    expect(customerStatusLabel('SEARCHING_DRIVER')).toBe('Nhà hàng đã nhận – đang tìm tài xế');
  });
});

describe('canCustomerCancel for rides', () => {
  it('allows SEARCHING_DRIVER and ASSIGNED but not PICKED_UP; food stays CREATED-only', () => {
    expect(canCustomerCancel('SEARCHING_DRIVER', null, 'RIDE')).toBe(true);
    expect(canCustomerCancel('ASSIGNED', null, 'RIDE')).toBe(true);
    expect(canCustomerCancel('PICKED_UP', null, 'RIDE')).toBe(false);
    expect(canCustomerCancel('SEARCHING_DRIVER', null, 'FOOD')).toBe(false);
    expect(canCustomerCancel('CREATED', null, 'FOOD')).toBe(true);
  });
});
