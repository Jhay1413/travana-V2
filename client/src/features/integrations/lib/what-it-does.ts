import type { AutoMessagesView } from "@/features/message-centre";
import { stateNote, type StateNote } from "@/features/message-centre";
import { AUTOMATIC_SCOPES, channelCopy } from "./channel-copy";

export interface DoesRow {
  key: string;
  label: string;
  /** The real On / Off / Paused state of an automatic message; absent for a plain line. */
  note?: StateNote;
}

export const BY_TEXT_LINE = "Automatic messages are sent by text message, not WhatsApp";

/**
 * "What it does" for a connected channel: a plain list. On WhatsApp the reminder lines are replaced by every automatic message
 * that can go by WhatsApp (all of them, out-of-hours reply included) with its real state (read from the Messages page's own data); `view` is undefined until it loads.
 */
export function whatItDoes(type: string, view: AutoMessagesView | undefined): DoesRow[] {
  const scopes = channelCopy(type).scopes;
  if (type !== "whatsapp") return scopes.map((label) => ({ key: label, label }));
  const plain = scopes.filter((s) => !AUTOMATIC_SCOPES.has(s)).map((label) => ({ key: label, label }));
  if (!view) return plain;
  if (view.channel !== "whatsapp") return [...plain, { key: "by-text", label: BY_TEXT_LINE }];
  const auto = view.items.map((i) => ({ key: i.key, label: i.name, note: stateNote(i) }));
  return [...plain.slice(0, 1), ...auto, ...plain.slice(1)];
}
