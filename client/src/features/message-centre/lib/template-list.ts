import type { MessageTemplateItem } from "../types";
import type { PillStatus } from "./pill-status";

export interface ListRowModel {
  key: string;
  name: string;
  /** The main status, then the extra "Changes not sent" / "Waiting for Meta" / "Rejected" next to an Approved pill. */
  pills: PillStatus[];
  sub: string;
}

function categoryLabel(category: MessageTemplateItem["category"]): string {
  return category === "MARKETING" ? "Marketing" : "Utility";
}

/** What the extra pill beside the main one says for an unsent or in-review edit. */
export function pendingPill(item: MessageTemplateItem): PillStatus | null {
  const change = item.pendingChange;
  if (!change) return null;
  switch (change.state) {
    case "not_sent":
    case "blocked":
      return "changes_not_sent";
    case "waiting":
      return "pending";
    case "rejected":
      return "rejected";
  }
}

export function listRowModel(item: MessageTemplateItem): ListRowModel {
  const extra = pendingPill(item);
  const sub = [categoryLabel(item.category)];
  if (item.pendingChange?.state === "blocked") sub.push("new version approved, switch not made");
  return { key: item.key, name: item.name, pills: extra ? [item.status, extra] : [item.status], sub: sub.join(" · ") };
}

/** True when any template is with Meta, so the list is worth re-checking. */
export function hasWaiting(items: readonly MessageTemplateItem[] | undefined): boolean {
  return (items ?? []).some((i) => i.status === "pending" || i.pendingChange?.state === "waiting");
}

/**
 * The key to select after a write. A write returns the item as it now stands, and its key can change (a draft that is
 * sent becomes `live:<providerId>`), so the selection follows the returned item. With no item the selection is kept.
 */
export function selectionAfterWrite(returned: Pick<MessageTemplateItem, "key"> | null | undefined, current: string | null): string | null {
  return returned?.key ?? current;
}

/** The item to show: the chosen one when it still exists, otherwise the first (or the new form when empty). */
export function resolveSelection(items: readonly MessageTemplateItem[], selectedKey: string | null): MessageTemplateItem | null {
  if (selectedKey === "new") return null;
  return items.find((i) => i.key === selectedKey) ?? items[0] ?? null;
}
