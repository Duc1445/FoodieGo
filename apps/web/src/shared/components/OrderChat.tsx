import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Card, CardHeader, CardTitle, CardContent, Button } from '@foodiego/ui';
import { ChatAPI, CHAT_DEGRADED_NOTICE, isChatDegraded } from '../services/chat.api';

export function OrderChat({ orderId }: { orderId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const key = ['chat', orderId];

  const { data: messages = [], isError, error } = useQuery({
    queryKey: key,
    queryFn: () => ChatAPI.getMessages(orderId),
    refetchInterval: 3000,
    retry: false,
  });

  const send = useMutation({
    mutationFn: (t: string) => ChatAPI.sendMessage(orderId, t),
    onSuccess: () => {
      setText('');
      queryClient.invalidateQueries({ queryKey: key });
    },
  });

  const degraded = (isError && isChatDegraded(error)) || (send.isError && isChatDegraded(send.error));
  const canSend = text.trim().length > 0 && !send.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSend) send.mutate(text.trim());
  };

  return (
    <Card data-testid="order-chat">
      <CardHeader>
        <CardTitle>Order Chat</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {degraded && (
          <div data-testid="chat-degraded-notice" role="status" className="text-sm rounded border border-yellow-300 bg-yellow-50 text-yellow-800 p-2">
            {CHAT_DEGRADED_NOTICE}
          </div>
        )}
        <div data-testid="chat-messages" className="max-h-64 overflow-y-auto space-y-2">
          {messages.map((m) => (
            <div key={m.id} data-testid="chat-message" className="text-sm">
              <span className="font-semibold">{m.senderRole}: </span>
              <span>{m.text}</span>
            </div>
          ))}
        </div>
        <form onSubmit={submit} className="flex gap-2">
          <input
            data-testid="chat-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type a message..."
            maxLength={1000}
            className="flex-1 p-2 border rounded text-black bg-white"
          />
          <Button type="submit" data-testid="chat-send" disabled={!canSend}>
            Send
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
