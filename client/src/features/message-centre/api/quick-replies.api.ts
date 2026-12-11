import axiosClient from "@/api/client/axios-client";
import type { QuickReply, QuickReplyInput } from "../types";
import { MESSAGE_CENTRE_ENDPOINTS } from "./endpoints";

const URLS = MESSAGE_CENTRE_ENDPOINTS.quickReplies;

export const quickRepliesApi = {
  list: async (): Promise<QuickReply[]> => {
    const { data } = await axiosClient.get<{ items: QuickReply[] }>(URLS.list);
    return data.items;
  },
  create: async (input: QuickReplyInput): Promise<QuickReply> => {
    const { data } = await axiosClient.post<QuickReply>(URLS.list, input);
    return data;
  },
  update: async (id: string, input: QuickReplyInput): Promise<QuickReply> => {
    const { data } = await axiosClient.put<QuickReply>(URLS.byId(id), input);
    return data;
  },
  remove: async (id: string): Promise<{ removed: true }> => {
    const { data } = await axiosClient.delete<{ removed: true }>(URLS.byId(id));
    return data;
  },
};
