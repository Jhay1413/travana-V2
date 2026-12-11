import type { TripExportColumn, TripSortKey } from "@shared/trip-explorer/trip-explorer.contract";

export type TripColumnKey = TripSortKey;

interface ColumnDef {
  label: string;
  /** CSS grid track. */
  width: string;
  /** Right-aligned number column. */
  numeric: boolean;
}

export const TRIP_COLUMNS: Record<TripColumnKey, ColumnDef> = {
  client: { label: "Client", width: "1.3fr", numeric: false },
  title: { label: "Title", width: "1.7fr", numeric: false },
  status: { label: "Status", width: "110px", numeric: false },
  travel: { label: "Travel date", width: "100px", numeric: false },
  guests: { label: "Guests", width: "110px", numeric: false },
  price: { label: "Price", width: "90px", numeric: true },
  profit: { label: "Profit", width: "80px", numeric: true },
  created: { label: "Created", width: "90px", numeric: false },
  kind: { label: "Type", width: "90px", numeric: false },
  agent: { label: "Agent", width: "110px", numeric: false },
  source: { label: "Came in by", width: "100px", numeric: false },
  margin: { label: "Margin", width: "70px", numeric: true },
};

/** Display order of every column. */
export const COLUMN_ORDER = Object.keys(TRIP_COLUMNS) as TripColumnKey[];

export const DEFAULT_COLUMNS: TripColumnKey[] = ["client", "title", "status", "travel", "guests", "price", "profit", "created"];

/** Client is always shown; the Agent column only when the user can see more than their own work. */
export function visibleColumns(selected: readonly TripColumnKey[], showAgent: boolean): TripColumnKey[] {
  return COLUMN_ORDER.filter((c) => c === "client" || (selected.includes(c) && (showAgent || c !== "agent")));
}

/** Columns the user may switch on or off. */
export function optionalColumns(showAgent: boolean): TripColumnKey[] {
  return COLUMN_ORDER.filter((c) => c !== "client" && (showAgent || c !== "agent"));
}

export function toggleColumn(selected: readonly TripColumnKey[], column: TripColumnKey): TripColumnKey[] {
  return selected.includes(column) ? selected.filter((c) => c !== column) : [...selected, column];
}

/** The grid-template-columns of every table row: a 44px tick column then one track per column. */
export function gridTemplate(columns: readonly TripColumnKey[]): string {
  const tracks = columns.map((c) => {
    const width = TRIP_COLUMNS[c].width;
    return width.endsWith("fr") ? `minmax(140px, ${width})` : width;
  });
  return ["44px", ...tracks].join(" ");
}

export function tableMinWidth(columns: readonly TripColumnKey[]): number {
  return 120 + columns.length * 110;
}

/** Columns the CSV can hold, in the CSV's own order. */
export function exportColumns(columns: readonly TripColumnKey[]): TripExportColumn[] {
  return [...columns];
}

export function isColumnKey(value: unknown): value is TripColumnKey {
  return typeof value === "string" && Object.hasOwn(TRIP_COLUMNS, value);
}

/** The first sort direction a header click gives: text columns A to Z, everything else biggest or newest first. */
export function firstSortDir(column: TripSortKey): "asc" | "desc" {
  return column === "client" || column === "title" ? "asc" : "desc";
}
