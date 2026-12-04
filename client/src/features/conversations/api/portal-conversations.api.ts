import axiosClient from "@/api/client/axios-client";
import { PORTAL_CONVERSATION_ENDPOINTS as EP } from "@/api/endpoints";
import type { SsBadgeCounts, SsConversation, SsPaginationMeta } from "./conversations.api";
import type { SsMessage } from "./messages.api";

// Typed client for the customer-portal chats shown in the Inbox as the "Portal" channel. Server module:
// server/v2/modules/portal-inbox. The wire shapes deliberately mirror the SendSeven ones (SsConversation, SsMessage,
// SsBadgeCounts) so map.ts reads both. The axios response interceptor unwraps the `{ success, message, data }` envelope.
//
// Never call this with a SendSeven id, and never call the SendSeven APIs with a portal id: inbox-conversations.api.ts
// is the one place that picks between them.

export type PortalConversation = SsConversation & { is_portal: true; client_id: string };

export interface PortalConversationList {
  items: PortalConversation[];
  pagination: SsPaginationMeta;
}

export interface PortalMessagesPage {
  items: SsMessage[];
  pagination: { page_size: number; has_more: boolean; next_cursor: string | null };
}

export type PortalBadgeCounts = SsBadgeCounts;

export interface ListPortalConversationsQuery {
  page?: number;
  pageSize?: number;
  /** Inbox tab: 'open' | 'snoozed' | 'closed' (closed = Done). */
  status?: string;
  /** 'me' | 'unassigned' | 'me_and_unassigned' | userId. */
  assignedTo?: string;
  unread?: boolean;
  search?: string;
  clientId?: string;
}

export interface ListPortalMessagesQuery {
  limit?: number;
  /** Id of the oldest message already loaded; only older ones come back. */
  before?: string;
}

export type PortalConversationType = "sales" | "admin" | "" | null;

export const portalConversationsApi = {
  list: async (query: ListPortalConversationsQuery = {}): Promise<PortalConversationList> => {
    const { data } = await axiosClient.get<PortalConversationList>(EP.list, {
      params: {
        page: query.page,
        page_size: query.pageSize,
        status: query.status,
        assigned_to: query.assignedTo,
        unread: query.unread,
        search: query.search,
        client_id: query.clientId,
      },
    });
    return data;
  },
  badgeCounts: async (): Promise<PortalBadgeCounts> => {
    const { data } = await axiosClient.get<PortalBadgeCounts>(EP.badgeCounts);
    return data;
  },
  getById: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.get<PortalConversation>(EP.byId(id));
    return data;
  },
  messages: async (id: string, query: ListPortalMessagesQuery = {}): Promise<PortalMessagesPage> => {
    const { data } = await axiosClient.get<PortalMessagesPage>(EP.messages(id), { params: { limit: query.limit, before: query.before } });
    return data;
  },
  send: async (id: string, text: string): Promise<SsMessage> => {
    const { data } = await axiosClient.post<SsMessage>(EP.messages(id), { text });
    return data;
  },
  markRead: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.read(id));
    return data;
  },
  markUnread: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.unread(id));
    return data;
  },
  assign: async (id: string, userId: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.assign(id, userId));
    return data;
  },
  unassign: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.delete<PortalConversation>(EP.assignment(id));
    return data;
  },
  snooze: async (id: string, snoozedUntil: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.snooze(id), { snoozed_until: snoozedUntil });
    return data;
  },
  unsnooze: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.delete<PortalConversation>(EP.snooze(id));
    return data;
  },
  close: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.close(id));
    return data;
  },
  reopen: async (id: string): Promise<PortalConversation> => {
    const { data } = await axiosClient.post<PortalConversation>(EP.reopen(id));
    return data;
  },
  setType: async (id: string, type: PortalConversationType): Promise<PortalConversation> => {
    const { data } = await axiosClient.patch<PortalConversation>(EP.type(id), { conversation_type: type });
    return data;
  },
};
