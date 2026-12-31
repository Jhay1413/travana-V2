import { AppError } from "../../utils/error-handler";
import { isSendSevenConfigured, sendSevenRequest, type SsQuery } from "../../utils/sendseven";
import type {
  ListConversationsParams,
  SsBadgeCounts,
  SsConversation,
  SsConversationList,
  SsWhatsappWindowStatus,
} from "./conversations.types";

// Repository layer: the ONLY place that talks to the SendSeven conversations
// API (via the shared client). Thin gateway — responses are forwarded as-is;
// typing/mapping happens client-side.
//
// An org with no SendSeven link has no conversations: the list and badge counts
// answer empty (so the Inbox and menu badge render cleanly); everything else goes
// through sendSevenRequest and fails closed with a 503 "not configured".

// `path` is relative to `/conversations` (e.g. "", "/${id}", "/badge-counts").
function request<T>(method: string, path: string, opts: { query?: SsQuery; body?: unknown } = {}): Promise<T> {
  return sendSevenRequest<T>(method, `/conversations${path}`, opts);
}

function listQuery(p: ListConversationsParams): SsQuery {
  return {
    page: p.page,
    page_size: p.pageSize,
    status: p.status,
    assigned_to: p.assignedTo,
    needs_reply: p.needsReply,
    filter: p.filter,
    contact_id: p.contactId,
    search: p.search,
    inbox_id: p.inboxId,
  };
}

export const conversationsRepository = {
  // The WhatsApp 24h window lives under /whatsapp, not /conversations.
  getWhatsappWindow(id: string): Promise<SsWhatsappWindowStatus> {
    return sendSevenRequest<SsWhatsappWindowStatus>("GET", `/whatsapp/conversations/${encodeURIComponent(id)}/whatsapp-window`);
  },

  // ── Reads ──
  list(params: ListConversationsParams): Promise<SsConversationList> {
    if (!isSendSevenConfigured()) {
      return Promise.resolve({
        items: [],
        pagination: { total: 0, page: params.page ?? 1, page_size: params.pageSize ?? 20, total_pages: 0, has_next: false, has_prev: false },
      });
    }
    return request("GET", "", { query: listQuery(params) });
  },

  getById(id: string): Promise<SsConversation> {
    return request("GET", `/${id}`, {});
  },

  badgeCounts(inboxId?: string): Promise<SsBadgeCounts> {
    if (!isSendSevenConfigured()) {
      return Promise.resolve({
        unanswered_assigned_to_me: 0,
        unassigned_count: 0,
        total_unanswered: 0,
        open_count: 0,
        snoozed_count: 0,
        is_multi_agent: false,
      });
    }
    return request("GET", "/badge-counts", { query: { inbox_id: inboxId } });
  },

  trendingTags(limit?: number): Promise<unknown> {
    return request("GET", "/analytics/trending-tags", { query: { limit } });
  },

  summary(id: string): Promise<unknown> {
    return request("GET", `/${id}/summary`, {});
  },

  previous(id: string, limit?: number): Promise<unknown> {
    return request("GET", `/${id}/previous`, { query: { limit } });
  },

  switchableChannels(id: string): Promise<unknown> {
    return request("GET", `/${id}/switchable-channels`, {});
  },

  senderOptions(id: string): Promise<unknown> {
    return request("GET", `/${id}/sender-options`, {});
  },

  botSession(id: string): Promise<unknown> {
    return request("GET", `/${id}/bot-session`, {});
  },

  availableBots(id: string): Promise<unknown> {
    return request("GET", `/${id}/available-bots`, {});
  },

  transcriptStatus(id: string, jobId: string): Promise<unknown> {
    return request("GET", `/${id}/transcript/${jobId}`, {});
  },

  // ── Writes: single conversation ──
  create(body: unknown): Promise<SsConversation> {
    return request("POST", "", { body });
  },

  update(id: string, body: Record<string, unknown>): Promise<SsConversation> {
    return request("PATCH", `/${id}`, { body });
  },

  assign(id: string, userId: string): Promise<SsConversation> {
    return request("POST", `/${id}/assign/${userId}`, {});
  },

  close(id: string, body: unknown): Promise<SsConversation> {
    return request("POST", `/${id}/close`, { body });
  },

  reopen(id: string): Promise<SsConversation> {
    return request("POST", `/${id}/reopen`, {});
  },

  snooze(id: string, body: { snoozed_until: string; reopen_on_message?: boolean }): Promise<SsConversation> {
    return request("POST", `/${id}/snooze`, { body });
  },

  unsnooze(id: string): Promise<SsConversation> {
    return request("DELETE", `/${id}/snooze`, {});
  },

  merge(id: string, body: unknown): Promise<SsConversation> {
    return request("POST", `/${id}/merge`, { body });
  },

  summarize(id: string): Promise<unknown> {
    return request("POST", `/${id}/summarize`, {});
  },

  transcriptExport(id: string, body: unknown): Promise<unknown> {
    return request("POST", `/${id}/transcript`, { body });
  },

  switchChannel(id: string, body: unknown): Promise<unknown> {
    return request("POST", `/${id}/switch-channel`, { body });
  },

  botDisable(id: string): Promise<unknown> {
    return request("POST", `/${id}/bot-session/disable`, {});
  },

  botEnable(id: string, botId?: string): Promise<unknown> {
    return request("POST", `/${id}/bot-session/enable`, { query: { bot_id: botId } });
  },

  // ── Writes: collection-level ──
  bulkClose(body: unknown): Promise<unknown> {
    return request("POST", "/bulk-close", { body });
  },

  searchSimilar(body: unknown): Promise<unknown> {
    return request("POST", "/search-similar", { body });
  },

  initiate(body: unknown): Promise<unknown> {
    return request("POST", "/initiate", { body });
  },

  checkExisting(body: unknown): Promise<unknown> {
    return request("POST", "/check-existing", { body });
  },

  openOrCreate(body: unknown): Promise<unknown> {
    return request("POST", "/open-or-create", { body });
  },
};
