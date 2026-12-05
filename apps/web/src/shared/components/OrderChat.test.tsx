import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderChat } from './OrderChat';
import { ChatAPI, isChatDegraded } from '../services/chat.api';

vi.mock('../services/chat.api', async (orig) => ({
  ...(await orig<typeof import('../services/chat.api')>()),
  ChatAPI: { getMessages: vi.fn(), sendMessage: vi.fn() },
}));

const renderChat = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OrderChat orderId="o1" />
    </QueryClientProvider>,
  );

describe('isChatDegraded', () => {
  it('detects 503 CHAT_DEGRADED, 5xx and network errors only', () => {
    expect(isChatDegraded({ response: { status: 503, data: { code: 'CHAT_DEGRADED' } } })).toBe(true);
    expect(isChatDegraded({ message: 'Network Error' })).toBe(true);
    expect(isChatDegraded({ response: { status: 403 } })).toBe(false);
  });
});

describe('OrderChat', () => {
  it('renders messages', async () => {
    vi.mocked(ChatAPI.getMessages).mockResolvedValue([
      { id: '1', senderId: 'u', senderRole: 'CUSTOMER', text: 'hello', createdAt: '' },
    ]);
    renderChat();
    expect(await screen.findByText('hello')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-degraded-notice')).toBeNull();
    expect(screen.getByTestId('chat-send')).toBeDisabled();
  });

  it('shows a non-blocking notice on 503 CHAT_DEGRADED and keeps the input usable', async () => {
    vi.mocked(ChatAPI.getMessages).mockRejectedValue({ response: { status: 503, data: { code: 'CHAT_DEGRADED' } } });
    renderChat();
    await waitFor(() => expect(screen.getByTestId('chat-degraded-notice')).toHaveTextContent('Chat tạm thời không khả dụng'));
    expect(screen.getByTestId('chat-input')).toBeEnabled();
  });
});
