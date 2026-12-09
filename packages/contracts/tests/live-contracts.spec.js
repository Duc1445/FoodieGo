import { EventFactory, eventValidator } from '../index.js';
import { EventRegistry } from '../../rabbit/src/registry/event.registry.js';

describe('Live dispatch contracts', () => {
  beforeAll(() => eventValidator.init());

  const cash = (payload) => EventFactory.create('CashCollected', 'Order', 'ord-1', payload);

  test('CashCollected valid with orderId, amount, currency, driverId', () => {
    expect(
      eventValidator.validate(
        cash({ orderId: 'ord-1', amount: 50000, currency: 'VND', driverId: 'drv-1' }),
      ),
    ).toBe(true);
  });

  test('CashCollected invalid without amount', () => {
    expect(() =>
      eventValidator.validate(cash({ orderId: 'ord-1', currency: 'VND', driverId: 'drv-1' })),
    ).toThrow();
  });

  test('OrderStatusChanged accepts serviceType, driverId, dropoff', () => {
    const e = EventFactory.create('OrderStatusChanged', 'Order', 'ord-1', {
      orderId: 'ord-1',
      toState: 'ASSIGNED',
      serviceType: 'RIDE',
      driverId: 'drv-1',
      dropoffLat: 16.05,
      dropoffLng: 108.2,
    });
    expect(eventValidator.validate(e)).toBe(true);
  });

  test('CashCollected routes to the payment topic', () => {
    expect(EventRegistry.getTopicFor('CashCollected')).toBe('foodiego.payment.events');
  });
});
