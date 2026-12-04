import type { Conversation } from "../../../types";
import { isPortalConversationId } from "../../../lib/portal-conversation-id";

/**
 * What the thread, composer and client pane offer for a conversation. A portal chat is plain text between staff and
 * the customer, in our own database: everything that is a SendSeven feature (or needs SendSeven message data) is off.
 * One decision per conversation, read by every component that shows or hides such a control, so they cannot disagree.
 */
export interface ConversationFeatures {
  /** Attach files to a reply. */
  attachments: boolean;
  /** The Internal note tab (notes are stored in SendSeven). */
  internalNotes: boolean;
  /** The WhatsApp 24-hour window notice, the update template and its reply modes. */
  whatsappWindow: boolean;
  /** Luna reply suggestions in the composer. */
  lunaSuggestions: boolean;
  /** Luna's per-conversation auto-reply toggle (and the Test AI tool). */
  lunaAutoReply: boolean;
  /** Tags on the conversation. */
  tags: boolean;
  /** Merge / switch channel / transcript style actions. */
  mergeAndSwitchChannel: boolean;
  /** "Create enquiry from this chat" (reads SendSeven message data and a SendSeven contact link). */
  createEnquiryFromChat: boolean;
  /** Link / unlink a SendSeven contact to a client (a portal chat already knows its client). */
  contactLink: boolean;
  /** The "typing…" presence ping to the customer. */
  typingIndicator: boolean;
}

const ALL_ON: ConversationFeatures = {
  attachments: true,
  internalNotes: true,
  whatsappWindow: true,
  lunaSuggestions: true,
  lunaAutoReply: true,
  tags: true,
  mergeAndSwitchChannel: true,
  createEnquiryFromChat: true,
  contactLink: true,
  typingIndicator: true,
};

const PORTAL: ConversationFeatures = {
  attachments: false,
  internalNotes: false,
  whatsappWindow: false,
  lunaSuggestions: false,
  lunaAutoReply: false,
  tags: false,
  mergeAndSwitchChannel: false,
  createEnquiryFromChat: false,
  contactLink: false,
  typingIndicator: false,
};

export function conversationFeatures(conversation: Pick<Conversation, "id" | "channel"> | null | undefined): ConversationFeatures {
  if (!conversation) return ALL_ON;
  return conversation.channel === "portal" || isPortalConversationId(conversation.id) ? PORTAL : ALL_ON;
}
