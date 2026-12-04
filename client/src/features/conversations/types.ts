// Unified-inbox domain types. A conversation is one thread with a contact on a
// single channel; the inbox aggregates every channel into one list.

export type ConversationChannel =
  | "email"
  | "sms"
  | "whatsapp"
  | "messenger"
  | "instagram"
  // A customer's portal chat: our own data, not SendSeven's (see lib/portal-conversation-id.ts).
  | "portal";

export type ConversationStatus = "open" | "closed";

// The inbox's three tabs. Snoozed is NOT a status on the provider side — a
// snoozed conversation's underlying status stays "open" — but it is served as
// its own tab and excluded from Open, so it needs its own filter value.
export type InboxTab = "open" | "snoozed" | "closed";

export type MessageDirection = "inbound" | "outbound";

export interface ConversationContact {
  id: string;
  displayName: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string;
  languages: string[];
  birthday?: string; // ISO date
  /** Channel-specific handle/address shown under "Contact Channels". */
  handle: string;
  handleLabel: string; // e.g. "Instagram (ID)", "Email", "Phone"
  customFields: { label: string; value: string }[];
}

export interface MessageAttachment {
  id: string;
  filename: string;
  contentType: string;
  /** Same-origin proxy URL that streams the file through our server. */
  url: string;
  /** True when the content type is an image, so the bubble renders it inline. */
  isImage: boolean;
}

export interface ConversationMessage {
  id: string;
  direction: MessageDirection;
  body: string;
  /** ISO timestamp. */
  sentAt: string;
  /** Set for outbound messages sent by a teammate. */
  authorName?: string;
  authorAvatarUrl?: string;
  /** Outbound reply authored by the Luna AI (reply worker), not a person. */
  isAi?: boolean;
  read?: boolean;
  /** Internal note (not sent to the contact) — rendered distinctly. */
  isNote?: boolean;
  /** Optional rich call-to-action rendered as a button inside the bubble. */
  cta?: { label: string };
  /** Portal "I'm interested" message: the deal it is about; the bubble links to it. */
  dealId?: string;
  /** Media/files on the message (images render inline, others as chips). */
  attachments?: MessageAttachment[];
}

export interface ConversationTag {
  id: string;
  name: string;
  color: string;
}

export interface Conversation {
  id: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  contact: ConversationContact;
  /** Human agent currently assigned, if any. */
  assignee?: string;
  /** Last message preview + time, precomputed for the list row. */
  preview: string;
  lastActivityAt: string; // ISO timestamp
  unread: boolean;
  /**
   * Raw provider "client is waiting on us" flag (`needs_reply`). Unlike `unread`
   * it is never cleared locally by opening a thread or sending a note.
   */
  needsReply: boolean;
  /** Parked until `snoozedUntil`; hidden from Open until then. */
  snoozed: boolean;
  /** ISO timestamp the snooze expires, when snoozed. */
  snoozedUntil?: string | null;
  tags?: ConversationTag[];
  /** SendSeven inbox this conversation belongs to (list row category line). */
  inboxId?: string | null;
  /** Agent-chosen classification, persisted on our side. */
  conversationType?: "sales" | "admin" | null;
  /** Portal conversations only: the customer's client id (the conversation already knows its client). */
  portalClientId?: string;
  messages: ConversationMessage[];
}
