import { jest } from '@jest/globals';

const connect = jest.fn();
jest.unstable_mockModule('amqplib', () => ({ default: { connect } }));
const { RabbitMQAdapter } = await import('../src/adapters/rabbitmq.adapter.js');

test('connect waits for the broker and limits each consumer to one message', async () => {
  const channel = { prefetch: jest.fn() };
  connect
    .mockRejectedValueOnce(new Error('ECONNREFUSED'))
    .mockResolvedValueOnce({ createConfirmChannel: async () => channel, on: jest.fn() });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});

  const adapter = new RabbitMQAdapter('amqp://test');
  adapter.reconnectDelayMs = 1;
  await adapter.connect();

  expect(connect).toHaveBeenCalledTimes(2);
  expect(channel.prefetch).toHaveBeenCalledWith(1);
  log.mockRestore();
});
