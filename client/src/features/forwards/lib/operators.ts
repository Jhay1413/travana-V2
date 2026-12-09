import type { ForwardOperatorRow } from "../types";

export const OPERATOR_COLOURS = ["#F59E0B", "#2D4262", "#3B82F6", "#10B981", "#CBD5E1"] as const;
export const TOP_OPERATORS = 4;

export interface OperatorShare {
  key: string;
  name: string;
  value: number;
  /** Whole percent of the 12-month total; the rows sum to 100. */
  pct: number;
  colour: string;
}

export interface OperatorsModel {
  /** Sum of every operator row, so it equals the 12-month commission total. */
  total: number;
  /** True when no operator has positive commission (the card shows its empty note). */
  empty: boolean;
  rows: OperatorShare[];
}

/** Whole percents that add up to 100 (largest remainder). All zero when the total is 0. */
export function sharePercents(values: number[]): number[] {
  const total = values.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((s, v) => s + v, 0);
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] += 1;
    left -= 1;
  }
  return floors;
}

/**
 * Top four operators with positive commission, then everything else (the smaller ones plus any operator with zero or
 * negative commission) summed into "Others", so the total always equals the 12-month commission. Percentages and
 * bar segments clamp negatives at 0.
 */
export function buildOperators(rows: ForwardOperatorRow[]): OperatorsModel {
  const sorted = [...rows].sort((a, b) => b.commission - a.commission);
  const positive = sorted.filter((r) => r.commission > 0);
  const top = positive.slice(0, TOP_OPERATORS).map((r) => ({ key: r.id ?? `name:${r.name}`, name: r.name, value: r.commission }));
  const rest = sorted.filter((r) => !positive.slice(0, TOP_OPERATORS).includes(r));
  const items = rest.length > 0 ? [...top, { key: "others", name: "Others", value: rest.reduce((sum, r) => sum + r.commission, 0) }] : top;
  const pcts = sharePercents(items.map((i) => Math.max(0, i.value)));
  return {
    total: items.reduce((sum, i) => sum + i.value, 0),
    empty: !positive.length,
    rows: items.map((i, idx) => ({ ...i, pct: pcts[idx], colour: OPERATOR_COLOURS[idx] ?? OPERATOR_COLOURS[OPERATOR_COLOURS.length - 1] })),
  };
}
