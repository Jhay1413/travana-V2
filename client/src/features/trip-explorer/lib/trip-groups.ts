import type { TripGroup, TripGroupKey, TripKind, TripRow } from "@shared/trip-explorer/trip-explorer.contract";
import { countText, formatMonth, gbp } from "./trip-format";
import { KIND_META, statusLabelFor } from "./trip-status";

export const GROUP_OPTIONS: Array<{ key: TripGroupKey; label: string }> = [
  { key: "none", label: "None" },
  { key: "status", label: "Status" },
  { key: "kind", label: "Type" },
  { key: "agent", label: "Agent" },
  { key: "month", label: "Travel month" },
  { key: "destination", label: "Destination" },
];

export type TableRowModel =
  | { type: "group"; key: string; label: string; count: string; totals: string }
  | { type: "item"; row: TripRow };

/** The key the server groups a row under (matches `TripGroup.key`). */
export function groupKeyOf(row: TripRow, groupBy: TripGroupKey): string {
  switch (groupBy) {
    case "status":
      return row.status;
    case "kind":
      return row.kind;
    case "agent":
      return row.agentId ?? "";
    case "month":
      return row.travelDate ? row.travelDate.slice(0, 7) : "";
    case "destination":
      return row.destination ?? "";
    default:
      return "";
  }
}

/** What a header name may depend on besides the group itself. */
export interface GroupLabelContext {
  /** The current kind filter: a status reads "Lost (quote)" only when every kind is showing. */
  kind: TripKind | "all";
  /** Agent id -> name, from the options. */
  agentNames: ReadonlyMap<string, string>;
}

const NO_CONTEXT: GroupLabelContext = { kind: "all", agentNames: new Map() };

/**
 * A header name for a group the summary did not return (it only matters while the summary is still loading). Same wording as
 * the server's: "Unassigned", "No travel date", "No destination"; an agent id is never shown.
 */
export function fallbackLabel(key: string, groupBy: TripGroupKey, ctx: GroupLabelContext = NO_CONTEXT): string {
  switch (groupBy) {
    case "status": return statusLabelFor(key, ctx.kind);
    case "kind": return KIND_META[key as TripKind]?.plural ?? key;
    case "agent": return key ? ctx.agentNames.get(key) ?? "Unassigned" : "Unassigned";
    case "month": return key ? formatMonth(key) : "No travel date";
    case "destination": return key || "No destination";
    default: return key || "None";
  }
}

function groupTotals(group: TripGroup): string {
  return `${gbp(group.price)} · ${gbp(group.profit)} profit`;
}

/**
 * The table's rows with a header row inserted wherever a new group starts. The server orders rows by group, in the
 * same order as `groups`; a group split across two pages gets its header again at the top of the next page.
 */
export function buildTableRows(
  items: readonly TripRow[],
  groups: readonly TripGroup[],
  groupBy: TripGroupKey,
  ctx: GroupLabelContext = NO_CONTEXT,
): TableRowModel[] {
  if (groupBy === "none") return items.map((row) => ({ type: "item", row }));
  const byKey = new Map(groups.map((g) => [g.key, g] as const));
  const out: TableRowModel[] = [];
  let current: string | null = null;
  for (const row of items) {
    const key = groupKeyOf(row, groupBy);
    if (key !== current) {
      current = key;
      const group = byKey.get(key);
      out.push({
        type: "group",
        key,
        label: group?.label || fallbackLabel(key, groupBy, ctx),
        count: group ? countText(group.count, "item", "items") : "",
        totals: group ? groupTotals(group) : "",
      });
    }
    out.push({ type: "item", row });
  }
  return out;
}
