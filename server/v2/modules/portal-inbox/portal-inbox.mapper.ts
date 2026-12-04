import { portalConversationId } from "../../utils/portal-conversation-id";
import { interestDealIdFromMessage, stripDealInterestMarker } from "../portal/portal-interest-text";
import type {
  PortalBadgeCountsDto,
  PortalBadgeRow,
  PortalConversationDto,
  PortalConversationLastMessageDto,
  PortalConversationRow,
  PortalLastMessage,
  PortalMessageDto,
  PortalMessageRecord,
} from "./portal-inbox.types";

const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function clientDisplayName(row: Pick<PortalConversationRow, "firstName" | "surname">): string {
  return [row.firstName, row.surname].map((p) => (p ?? "").trim()).filter(Boolean).join(" ") || "Portal customer";
}

/** The customer is waiting on us: their message is the newest one. */
export function needsReply(row: Pick<PortalConversationRow, "lastCustomerAt" | "lastAgentAt">): boolean {
  if (!row.lastCustomerAt) return false;
  return !row.lastAgentAt || row.lastCustomerAt.getTime() > row.lastAgentAt.getTime();
}

/** A snooze only counts while it is still in the future; a lapsed one reads as open. */
export function activeSnooze(row: Pick<PortalConversationRow, "status" | "snoozedUntil">, now: Date): Date | null {
  if (row.status === "done" || !row.snoozedUntil) return null;
  return row.snoozedUntil.getTime() > now.getTime() ? row.snoozedUntil : null;
}

/** A deal id only for a customer message with the exact shape the interest flow writes (see interestDealIdFromMessage). */
function dealIdOf(sender: "client" | "agent", text: string): string | null {
  return sender === "client" ? interestDealIdFromMessage(text) : null;
}

/** The deal-id marker is hidden only on a genuine interest message; any other text (an agent's too) is shown as stored. */
function visibleText(sender: "client" | "agent", text: string): string {
  return dealIdOf(sender, text) ? stripDealInterestMarker(text) : text;
}

function toLastMessage(last: PortalLastMessage | undefined): PortalConversationLastMessageDto | null {
  if (!last) return null;
  return {
    text: visibleText(last.sender, last.text),
    message_type: "text",
    direction: last.sender === "client" ? "inbound" : "outbound",
    created_at: iso(last.createdAt),
    is_internal: false,
    deal_id: dealIdOf(last.sender, last.text),
  };
}

export function toConversationDto(row: PortalConversationRow, last: PortalLastMessage | undefined, now: Date): PortalConversationDto {
  const name = clientDisplayName(row);
  const done = row.status === "done";
  return {
    id: portalConversationId(row.clientId),
    tenant_id: row.orgId,
    channel_id: "portal",
    channel_type: "portal",
    status: done ? "closed" : "open",
    created_at: iso(row.firstMessageAt),
    updated_at: iso(row.lastMessageAt),
    contact_id: row.clientId,
    client_id: row.clientId,
    contact: { id: row.clientId, name, phone: row.phone, email: row.email },
    subject: name,
    assigned_user_id: row.assignedUserId,
    assigned_user: row.assignedUserId ? { id: row.assignedUserId, name: row.assigneeName ?? "Unknown" } : null,
    conversation_type: row.conversationType,
    last_message_at: iso(row.lastMessageAt),
    last_message: toLastMessage(last),
    is_live_chat: false,
    is_email: false,
    is_portal: true,
    needs_reply: needsReply(row),
    unread: row.unreadCount > 0,
    unread_count: row.unreadCount,
    snoozed_until: isoOrNull(activeSnooze(row, now)),
    snooze_reopen_on_message: true,
    // When the state row last changed (the Done click); null for a conversation Done only by the no-row default.
    closed_at: done ? isoOrNull(row.stateUpdatedAt) : null,
    tags: [],
    inbox_id: null,
    last_customer_message_at: isoOrNull(row.lastCustomerAt),
    last_agent_message_at: isoOrNull(row.lastAgentAt),
  };
}

export function toMessageDto(m: PortalMessageRecord, clientId: string, clientName: string): PortalMessageDto {
  const fromCustomer = m.sender === "client";
  const agentName = m.agentName?.trim() || "Agent";
  return {
    id: m.id,
    conversation_id: portalConversationId(clientId),
    direction: fromCustomer ? "inbound" : "outbound",
    message_type: "text",
    status: "delivered",
    created_at: iso(m.createdAt),
    sent_at: iso(m.createdAt),
    text: visibleText(m.sender, m.text),
    is_internal: false,
    attachments: [],
    sender_type: m.sender,
    sender_name: fromCustomer ? clientName : agentName,
    agent_id: fromCustomer ? null : m.agentId,
    deal_id: dealIdOf(m.sender, m.text),
    meta: fromCustomer ? null : { source: "travana-agent", agent: { name: agentName } },
  };
}

export function toBadgeCountsDto(row: PortalBadgeRow): PortalBadgeCountsDto {
  return {
    open_count: row.open,
    snoozed_count: row.snoozed,
    unassigned_count: row.unassigned,
    total_unanswered: row.unanswered,
    unanswered_assigned_to_me: row.unansweredMine,
    unread_count: row.unread,
    unread_assigned_to_me: row.unreadMine,
    is_multi_agent: false,
  };
}

export const EMPTY_BADGE_COUNTS: PortalBadgeCountsDto = toBadgeCountsDto({
  open: 0,
  snoozed: 0,
  unassigned: 0,
  unanswered: 0,
  unansweredMine: 0,
  unread: 0,
  unreadMine: 0,
});
