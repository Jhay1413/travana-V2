import { DETAIL_LABELS } from "@shared/messages/details";
import type { MessageDetailKey, ReplyChannel } from "@shared/messages/message-centre.contract";
import type { ConversationChannel } from "../../../types";

/** Ready-made replies exist for four channels. Email and SMS conversations never show the button. */
export function quickReplyChannel(channel: ConversationChannel): ReplyChannel | null {
  switch (channel) {
    case "whatsapp":
    case "messenger":
    case "instagram":
    case "portal":
      return channel;
    default:
      return null;
  }
}

/** Puts the rendered text after whatever the agent already typed (a blank line is not added to an empty box). */
export function appendReply(existing: string, text: string): string {
  if (!existing.trim()) return text;
  const separator = /\s$/.test(existing) ? "" : "\n";
  return `${existing}${separator}${text}`;
}

/** "Fill in: First name, Destination" or null when nothing is missing. */
export function fillInNote(unresolved: readonly MessageDetailKey[]): string | null {
  if (unresolved.length === 0) return null;
  return `Fill in: ${unresolved.map((key) => DETAIL_LABELS[key]).join(", ")}`;
}

/** Lower-case search over the title and the message as the agent reads it. */
export function matchesQuickReply(reply: { title: string; body: string }, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return `${reply.title} ${reply.body}`.toLowerCase().includes(q);
}
