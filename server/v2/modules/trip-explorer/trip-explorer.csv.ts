import {
  TRIP_EXPORT_COLUMNS,
  TRIP_SOURCE_LABELS,
  type TripExportColumn,
  type TripRow,
} from "@shared/trip-explorer/trip-explorer.contract";
import { guardFormula, quoteCell } from "../tour-operator/tour-operator-csv";
import { ukDateString } from "../../utils/london-dates";
import { KIND_LABELS_SINGULAR, statusLabel } from "./trip-explorer.labels";

export const TRIP_CSV_HEADERS: Record<TripExportColumn, string> = {
  client: "Client",
  title: "Trip",
  status: "Status",
  travel: "Travel date",
  guests: "Guests",
  price: "Price",
  profit: "Profit",
  created: "Created",
  kind: "Type",
  agent: "Agent",
  source: "Came in by",
  margin: "Margin %",
};

const money = (n: number | null): string => (n === null ? "" : n.toFixed(2));

/** Profit as a share of price, one decimal; blank when either is missing or the price is not above zero. */
export function marginPercent(price: number | null, profit: number | null): number | null {
  return price !== null && profit !== null && price > 0 ? (profit / price) * 100 : null;
}

function cell(row: TripRow, column: TripExportColumn): string {
  switch (column) {
    case "client": return row.clientName;
    case "title": return row.reference ? `${row.reference} · ${row.title}` : row.title;
    case "status": return statusLabel(row.status);
    case "travel": return row.travelDate ?? "";
    case "guests": return String(row.guests);
    case "price": return money(row.price);
    case "profit": return money(row.profit);
    case "created": return ukDateString(new Date(row.createdAt));
    case "kind": return KIND_LABELS_SINGULAR[row.kind];
    case "agent": return row.agentName ?? "";
    case "source": return row.source ? TRIP_SOURCE_LABELS[row.source] : "";
    case "margin": {
      const m = marginPercent(row.price, row.profit);
      return m === null ? "" : m.toFixed(1);
    }
  }
}

/**
 * UTF-8 with BOM, CRLF, RFC 4180 quoting, formula-injection guard on every cell (same helpers as the Forwards export).
 * Columns are always written in the contract's order, whatever order they were asked for.
 */
export function buildTripCsv(rows: readonly TripRow[], requested: readonly TripExportColumn[]): string {
  const wanted = new Set(requested);
  const columns = TRIP_EXPORT_COLUMNS.filter((c) => wanted.has(c));
  const lines: string[][] = [columns.map((c) => TRIP_CSV_HEADERS[c])];
  for (const row of rows) lines.push(columns.map((c) => cell(row, c)));
  const body = lines.map((cells) => cells.map((c) => quoteCell(guardFormula(c))).join(",")).join("\r\n");
  return `﻿${body}\r\n`;
}
