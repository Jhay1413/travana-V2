import type { GridRow } from "../types";
import { money, sum } from "./grid-format";
import { paceTarget, targetOf, yearToDate, type GridClock } from "./grid-model";

export interface AttentionItem {
  key: string;
  kind: "behind" | "mismatch" | "unset";
  tag: string;
  title: string;
  text: string;
}

export const ATTENTION_MAX = 6;
/** More than this far behind pace on profit gets listed. */
export const BEHIND_PACE_RATIO = 0.95;

/**
 * A shop whose stored target differs from the total of the agent rows shown under it (data from before the sharing rule).
 * Nothing is changed on read; saving the shop shares its figure out. Null when they agree or the shop has no target.
 */
export function shopMismatch(shop: GridRow, rows: readonly GridRow[]): { shopTotal: number; agentsTotal: number } | null {
  const target = targetOf(shop, "profit");
  if (shop.kind !== "shop" || !target || !shop.sellers) return null;
  // Every agent row shown under the shop (current sellers and anyone still holding a target).
  const months = Array.from({ length: 12 }, (_, m) => sum(rows.filter((r) => r.kind === "agent" && r.branchId === shop.branchId).map((r) => targetOf(r, "profit")?.[m] ?? 0)));
  return months.some((v, m) => v !== target[m]) ? { shopTotal: sum(target), agentsTotal: sum(months) } : null;
}

/** People and shops behind pace on profit this year, then next-year targets still not set. */
export function buildAttention(thisRows: readonly GridRow[], nextRows: readonly GridRow[], nextYear: number, clock: GridClock): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const row of thisRows) {
    const target = targetOf(row, "profit");
    if (!target) continue;
    const expected = paceTarget(target, clock);
    if (expected <= 0) continue;
    const so = yearToDate(row.profit.actual, clock);
    const ratio = so / expected;
    if (ratio < BEHIND_PACE_RATIO) {
      items.push({
        key: `behind|${row.key}`,
        kind: "behind",
        tag: "!",
        title: `${row.name} is ${Math.round((1 - ratio) * 100)}% behind pace`,
        text: `Profit ${money(so)} so far against ${money(expected)} expected by today.`,
      });
    }
  }
  const mismatches = (rows: readonly GridRow[], label: string): AttentionItem[] =>
    rows.flatMap((row) => {
      const m = shopMismatch(row, rows);
      return m
        ? [{
            key: `mismatch|${label}|${row.key}`,
            kind: "mismatch" as const,
            tag: "!",
            title: `${row.name}: ${label}target ${money(m.shopTotal)} differs from its agents' total ${money(m.agentsTotal)}.`,
            text: "Open the shop and save to share it out.",
          }]
        : [];
    });
  items.push(...mismatches(thisRows, ""), ...mismatches(nextRows, `${nextYear} `));
  for (const row of nextRows) {
    // Only profit targets can be set; a missing bookings target is worked out, so it is never listed.
    if (!targetOf(row, "profit")) {
      items.push({
        key: `unset|${row.key}`,
        kind: "unset",
        tag: "+",
        title: `${row.name}: ${nextYear} profit target not set`,
        text: "Set these before 1 January so the month view starts tracking.",
      });
    }
  }
  return items.slice(0, ATTENTION_MAX);
}
