// Customer portal chats as a "Portal" channel in the staff Inbox. One conversation per customer, id "portal:<clientId>".
// The wire shapes are snake_case and deliberately match the SendSeven-backed Inbox payloads (SsConversation, SsMessage,
// SsBadgeCounts) so the client's existing mappers read them unchanged.

import type { ConversationType } from "../conversations/conversations-assignment.repository";

export type { ConversationType };

/** Stored status of a conversation. A snooze is "open" with a snoozed_until in the future. */
export type PortalConversationStatus = "open" | "done";

/** The Inbox tabs: Open, Snoozed, and Done (the Inbox's own tab is called "closed" on the wire). */
export type PortalListStatus = "open" | "snoozed" | "done";

/** A snooze this far away (or further) is the Inbox's way of saying "Done" (see client row-status isDoneSnooze). */
export const DONE_SNOOZE_DAYS = 300;

/**
 * The name on an automatic reply (the out-of-hours message). Such a row is an agent row written by no user (agent_id null)
 * under this name; it counts as neither "staff answered" nor "Done" in the Inbox. The customer sees it like any reply.
 */
export const PORTAL_AUTOMATIC_SENDER = "Your Travel Agent";

export const DEFAULT_PAGE_SIZE = 30;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_MESSAGE_PAGE_SIZE = 50;
export const MAX_MESSAGE_PAGE_SIZE = 100;

export interface PortalInboxListParams {
  page: number;
  pageSize: number;
  status?: PortalListStatus;
  /** "me" | "unassigned" | "me_and_unassigned" | <user id>. */
  assignedTo?: string;
  unread?: boolean;
  search?: string;
  clientId?: string;
}

/** One conversation as the repository reads it (messages aggregated, state left-joined; no state row = nulls). */
export interface PortalConversationRow {
  clientId: string;
  orgId: string;
  firstName: string | null;
  surname: string | null;
  phone: string | null;
  email: string | null;
  firstMessageAt: Date;
  lastMessageAt: Date;
  lastCustomerAt: Date | null;
  lastAgentAt: Date | null;
  unreadCount: number;
  status: PortalConversationStatus | null;
  snoozedUntil: Date | null;
  assignedUserId: string | null;
  assigneeName: string | null;
  conversationType: ConversationType | null;
  staffLastReadAt: Date | null;
  /** When the state row last changed; null when there is no row. */
  stateUpdatedAt: Date | null;
}

export interface PortalLastMessage {
  clientId: string;
  sender: "client" | "agent";
  text: string;
  createdAt: Date;
}

export interface PortalMessageRecord {
  id: string;
  sender: "client" | "agent";
  agentId: string | null;
  agentName: string | null;
  text: string;
  createdAt: Date;
}

export interface PortalMessagesPage {
  rows: PortalMessageRecord[];
  hasMore: boolean;
}

/** What a state change writes. "now" is the database's clock, so it compares correctly with message times. */
export interface PortalStatePatch {
  status?: PortalConversationStatus;
  snoozedUntil?: Date | null;
  assignedUserId?: string | null;
  conversationType?: ConversationType | null;
  /** Takes the user only if nobody is assigned at the moment of the write (never overwrites a concurrent assignment). */
  assignedUserIdIfUnassigned?: string;
  staffLastReadAt?: "now" | Date | null;
  /**
   * The status a NEW state row starts with (ignored when a row exists). A conversation with no row reads as Done when the
   * last message is the agent's, so a write that creates its row must not silently turn that into Open.
   */
  statusIfNew?: PortalConversationStatus;
}

export interface PortalBadgeRow {
  open: number;
  snoozed: number;
  unassigned: number;
  unanswered: number;
  unansweredMine: number;
  unread: number;
  unreadMine: number;
}

export interface PortalLiveChatLink {
  clientId: string;
  orgId: string;
}

export interface PortalStaffMember {
  id: string;
  name: string;
}

// ── Wire shapes ─────────────────────────────────────────────────────────────

export interface PortalConversationLastMessageDto {
  text: string;
  message_type: "text";
  direction: "inbound" | "outbound";
  created_at: string;
  is_internal: false;
  /** Set when the customer's message is an "I'm interested" tap on a deal. */
  deal_id: string | null;
}

export interface PortalConversationDto {
  id: string;
  tenant_id: string;
  channel_id: "portal";
  channel_type: "portal";
  /** "open" or "closed" (= Done). A snoozed conversation stays "open" and carries snoozed_until. */
  status: "open" | "closed";
  created_at: string;
  updated_at: string;
  contact_id: string;
  client_id: string;
  contact: { id: string; name: string; phone: string | null; email: string | null };
  subject: string;
  assigned_user_id: string | null;
  assigned_user: { id: string; name: string } | null;
  conversation_type: ConversationType | null;
  last_message_at: string;
  last_message: PortalConversationLastMessageDto | null;
  is_live_chat: false;
  is_email: false;
  is_portal: true;
  /** The customer is waiting on us: the last message is theirs. */
  needs_reply: boolean;
  unread: boolean;
  unread_count: number;
  /** Future snooze end, else null (an expired snooze reads as open). */
  snoozed_until: string | null;
  snooze_reopen_on_message: true;
  closed_at: string | null;
  tags: [];
  inbox_id: null;
  last_customer_message_at: string | null;
  last_agent_message_at: string | null;
}

export interface PortalPaginationDto {
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
  next_cursor: null;
  prev_cursor: null;
}

export interface PortalConversationListDto {
  items: PortalConversationDto[];
  pagination: PortalPaginationDto;
}

export interface PortalMessageDto {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound";
  message_type: "text";
  status: "delivered";
  created_at: string;
  sent_at: string;
  text: string;
  is_internal: false;
  attachments: [];
  /** "client" | "agent". */
  sender_type: "client" | "agent";
  sender_name: string;
  agent_id: string | null;
  /** The deal an "I'm interested" message is about; the raw [deal:<id>] marker is never exposed. */
  deal_id: string | null;
  /** Same author meta the Inbox stamps on staff replies, so the existing UI shows the staff member's name. */
  meta: { source: "travana-agent"; agent: { name: string } } | null;
}

export interface PortalMessagesPageDto {
  items: PortalMessageDto[];
  pagination: { page_size: number; has_more: boolean; next_cursor: string | null };
}

export interface PortalBadgeCountsDto {
  open_count: number;
  snoozed_count: number;
  unassigned_count: number;
  total_unanswered: number;
  unanswered_assigned_to_me: number;
  unread_count: number;
  unread_assigned_to_me: number;
  is_multi_agent: false;
}
