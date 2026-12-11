import axiosClient from "@/api/client/axios-client";
import { MESSAGE_CENTRE_ENDPOINTS } from "@/api/endpoints";
import type { QuickReply, RenderedReply, ReplyChannel } from "@shared/messages/message-centre.contract";

const URLS = MESSAGE_CENTRE_ENDPOINTS.quickReplies;

// The Inbox only reads ready-made replies and asks for one to be filled in. Managing them lives on the Messages page.
export const quickRepliesApi = {
  available: async (channel: ReplyChannel): Promise<QuickReply[]> => {
    const { data } = await axiosClient.get<{ items: QuickReply[] }>(URLS.available, { params: { channel } });
    return data.items;
  },
  /** Returns text only; nothing is sent. */
  render: async (id: string, conversationId: string): Promise<RenderedReply> => {
    const { data } = await axiosClient.post<RenderedReply>(URLS.render(id), { conversationId });
    return data;
  },
};
