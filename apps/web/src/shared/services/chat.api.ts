import { api } from '../api/api';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderRole: string;
  text: string;
  createdAt: string;
}

/** True for 503 CHAT_DEGRADED or any network-level failure (no HTTP response). */
export function isChatDegraded(err: any): boolean {
  if (!err) return false;
  if (!err.response) return true;
  const status = err.response.status;
  return status === 503 || err.response.data?.code === 'CHAT_DEGRADED' || status >= 500;
}

export const ChatAPI = {
  getMessages: async (orderId: string): Promise<ChatMessage[]> => {
    const res = await api.get(`/chat/${orderId}/messages`);
    const body = res.data;
    return body?.messages ?? body?.data?.messages ?? [];
  },
  sendMessage: async (orderId: string, text: string): Promise<ChatMessage> => {
    const res = await api.post(`/chat/${orderId}/messages`, { text });
    return res.data?.data ?? res.data?.message ?? res.data;
  },
};

export const CHAT_DEGRADED_NOTICE = 'Chat tạm thời không khả dụng';
