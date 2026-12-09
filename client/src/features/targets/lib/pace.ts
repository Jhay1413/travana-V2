import type { GridRow } from "../types";
import { paceTarget, targetOf, yearToDate, type GridClock } from "./grid-model";

export type PaceBand = "hit" | "near" | "miss";

/** Hit at 100% or more, within 10% is amber, anything further short is red. */
export function paceBand(ratio: number): PaceBand {
  return ratio >= 1 ? "hit" : ratio >= 0.9 ? "near" : "miss";
}

export interface PaceRow {
  key: string;
  name: string;
  ratio: number;
  pct: string;
  band: PaceBand;
  /** Bar width, 0 to 100 (full width at 120% of pace). */
  width: number;
}

/** Agents and homeworkers ranked by profit against pace this year; rows with no profit target are left out. */
export function buildPaceRows(rows: readonly GridRow[], clock: GridClock): PaceRow[] {
  const out: PaceRow[] = [];
  for (const row of rows) {
    if (row.kind === "shop") continue;
    const target = targetOf(row, "profit");
    if (!target) continue;
    const expected = paceTarget(target, clock);
    if (expected <= 0) continue;
    const ratio = yearToDate(row.profit.actual, clock) / expected;
    out.push({ key: row.key, name: row.name, ratio, pct: `${Math.round(ratio * 100)}%`, band: paceBand(ratio), width: Math.max(0, Math.min(100, Math.round((ratio / 1.2) * 100))) });
  }
  return out.sort((a, b) => b.ratio - a.ratio);
}
