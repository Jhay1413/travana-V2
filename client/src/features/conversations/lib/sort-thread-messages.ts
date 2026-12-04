import type { ConversationMessage } from "../types";

/**
 * A thread in time order. Messages with the same timestamp keep a stable order: by id when `tieBreakById` is set (portal
 * threads, whose pages can arrive in any order and often share a second), otherwise in the order they were given
 * (SendSeven threads, unchanged). Returns a new array.
 */
export function sortThreadMessages(messages: readonly ConversationMessage[], opts: { tieBreakById?: boolean } = {}): ConversationMessage[] {
  return [...messages].sort((a, b) => {
    const diff = new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime();
    if (diff !== 0 && !Number.isNaN(diff)) return diff;
    if (opts.tieBreakById) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    return 0;
  });
}
