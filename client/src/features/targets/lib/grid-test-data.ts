import type { GridRow, GridRowKind, MetricSeries } from "../types";

export const zeros = (): number[] => Array<number>(12).fill(0);
export const flat = (n: number): number[] => Array<number>(12).fill(n);

export function series(over: Partial<MetricSeries> = {}): MetricSeries {
  return { target: null, actual: zeros(), stretchPercent: null, ...over };
}

export function gridRow(over: Partial<GridRow> & { key: string }): GridRow {
  const kind: GridRowKind = over.kind ?? "agent";
  return {
    kind,
    branchId: "b1",
    branchName: "Houghton",
    userId: kind === "shop" ? null : `u-${over.key}`,
    name: over.key,
    memberCount: null,
    profit: series(),
    bookings: series(),
    bonus: null,
    ...over,
  };
}

/** December, 23% through: month index 11. */
export const DEC = { monthIndex: 11, share: 0.25 };
