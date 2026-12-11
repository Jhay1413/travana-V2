import { fromDisplay, toDisplay } from "@shared/messages/placeholders";
import { LIMITS, type MessageDetailKey, type QuickReply, type QuickReplyInput, type ReplyChannel } from "../types";
import { limitText } from "./limited-input";

/** The only details a ready-made update can carry (the server refuses any other). */
export const UPDATE_DETAIL_KEYS: readonly MessageDetailKey[] = [
  "first_name",
  "destination",
  "departure_date",
  "agent_name",
  "shop_phone",
];

/** Channels an update can be sent on, with the words staff see. No Telegram, no Live chat. */
export const UPDATE_CHANNELS: readonly { value: ReplyChannel; label: string }[] = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "messenger", label: "Messenger" },
  { value: "instagram", label: "Instagram" },
  { value: "portal", label: "Customer Hub" },
];

export type UpdateVisibility = QuickReply["visibility"];

export const VISIBILITY_OPTIONS: readonly { value: UpdateVisibility; label: string }[] = [
  { value: "team", label: "Whole team" },
  { value: "me", label: "Just me" },
];

/** What the editor holds. `text` is the display form ({First name}); it is stored as {{first_name}}. */
export interface UpdateDraft {
  title: string;
  text: string;
  channels: ReplyChannel[];
  visibility: UpdateVisibility;
}

export const NEW_UPDATE_ID = "new";

export function emptyDraft(): UpdateDraft {
  return { title: "", text: "", channels: ["whatsapp", "messenger"], visibility: "team" };
}

export function draftFromReply(reply: QuickReply): UpdateDraft {
  return {
    title: reply.title,
    text: toDisplay(reply.body),
    channels: [...reply.channels],
    visibility: reply.visibility,
  };
}

/** Same order as the channel chips, so toggling on and off never reorders what is saved. */
function orderedChannels(channels: readonly ReplyChannel[]): ReplyChannel[] {
  return UPDATE_CHANNELS.map((c) => c.value).filter((c) => channels.includes(c));
}

export function toggleChannel(channels: readonly ReplyChannel[], channel: ReplyChannel): ReplyChannel[] {
  return orderedChannels(channels.includes(channel) ? channels.filter((c) => c !== channel) : [...channels, channel]);
}

export function toInput(draft: UpdateDraft): QuickReplyInput {
  return {
    title: draft.title.trim(),
    body: fromDisplay(draft.text.trim()),
    channels: orderedChannels(draft.channels),
    visibility: draft.visibility,
  };
}

/** Length of the stored form: the 700 limit applies to this, not to the shorter {First name} display. */
export function storedLength(displayText: string): number {
  return fromDisplay(displayText).length;
}

/** Cuts the display text from the end until the stored form fits `max` (typing and pasting stop at the limit). */
export function clampBody(displayText: string, max: number = LIMITS.replyBody): string {
  let text = displayText;
  while (text.length > 0 && storedLength(text) > max) {
    text = limitText(text, Math.max(0, text.length - Math.max(1, storedLength(text) - max)));
  }
  return text;
}

/** "42 of 700 characters" */
export function bodyCounter(displayText: string): string {
  return `${storedLength(displayText).toLocaleString("en-GB")} of ${LIMITS.replyBody.toLocaleString("en-GB")} characters`;
}

/** Adds "{First name}" at the cursor, with a space before it when it would otherwise touch a word. */
export function insertAtCursor(
  text: string,
  cursor: number,
  key: MessageDetailKey,
  labelOf: (k: MessageDetailKey) => string,
): { text: string; cursor: number } {
  const at = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const token = `{${labelOf(key)}}`;
  return { text: `${before}${lead}${token}${after}`, cursor: before.length + lead.length + token.length };
}

/** First problem in the draft, worded for staff, or null when it can be saved. */
export function draftProblem(draft: UpdateDraft): string | null {
  if (!draft.title.trim() || !draft.text.trim()) return "Give it a name and a message.";
  if (draft.channels.length === 0) return "Pick at least one channel.";
  if (draft.title.trim().length > LIMITS.replyTitle) return `Keep the name under ${LIMITS.replyTitle} characters.`;
  if (storedLength(draft.text.trim()) > LIMITS.replyBody) return `Keep the message under ${LIMITS.replyBody} characters.`;
  return null;
}

/** "used 12×" or "new" */
export function usedLabel(count: number): string {
  return count > 0 ? `used ${count}×` : "new";
}

/** One-line snippet for the list, with {Label} placeholders. */
export function snippetOf(body: string): string {
  return toDisplay(body).replace(/\s+/g, " ").trim();
}

/** Search over the name and the message as staff read it. */
export function filterReplies(replies: readonly QuickReply[], query: string): QuickReply[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...replies];
  return replies.filter((r) => `${r.title} ${toDisplay(r.body)}`.toLowerCase().includes(q));
}

/** Question shown beside the inline delete confirmation (decision 10). Based on what is saved, not the unsaved draft. */
export function deleteQuestion(savedVisibility: UpdateVisibility): string {
  return savedVisibility === "me" ? "Delete this update?" : "Delete for everyone?";
}

/**
 * "Just me" is only allowed on a reply the person wrote (the server answers 403 otherwise).
 * A new update is always theirs.
 */
export function privateOption(reply: QuickReply | null): { disabled: boolean; reason: string | undefined } {
  if (!reply || reply.isMine) return { disabled: false, reason: undefined };
  return { disabled: true, reason: "Only the person who wrote this update can make it private." };
}

interface ApiErrorLike {
  message?: string;
  response?: { data?: { message?: string; error?: string } };
}

/** Server message (validation text, 403, 404), falling back to a plain sentence. */
export function serverMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  const e = err as ApiErrorLike | null;
  return e?.response?.data?.message || e?.response?.data?.error || e?.message || fallback;
}
