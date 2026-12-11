import { describe, expect, it } from "vitest";
import { TRIP_EXPORT_COLUMNS } from "@shared/trip-explorer/trip-explorer.contract";
import {
  COLUMN_ORDER,
  DEFAULT_COLUMNS,
  exportColumns,
  firstSortDir,
  gridTemplate,
  isColumnKey,
  optionalColumns,
  tableMinWidth,
  toggleColumn,
  visibleColumns,
} from "./trip-columns";

describe("table columns", () => {
  it("accepts only real column keys, never inherited object properties", () => {
    expect(isColumnKey("price")).toBe(true);
    for (const bad of ["toString", "constructor", "__proto__", "nope", 7, null]) expect(isColumnKey(bad)).toBe(false);
  });

  it("matches the CSV's columns one for one", () => {
    expect([...COLUMN_ORDER].sort()).toEqual([...TRIP_EXPORT_COLUMNS].sort());
  });

  it("builds the grid template with the 44px tick column first", () => {
    expect(gridTemplate(["client", "status", "price"])).toBe("44px minmax(140px, 1.3fr) 110px 90px");
  });

  it("sizes the table by its column count", () => {
    expect(tableMinWidth(DEFAULT_COLUMNS)).toBe(120 + 8 * 110);
  });

  it("always keeps Client and orders by the master order", () => {
    expect(visibleColumns(["price", "status"], false)).toEqual(["client", "status", "price"]);
  });

  it("hides the Agent column unless the user sees the team", () => {
    expect(visibleColumns(["agent", "price"], false)).toEqual(["client", "price"]);
    expect(visibleColumns(["agent", "price"], true)).toEqual(["client", "price", "agent"]);
    expect(optionalColumns(false)).not.toContain("agent");
    expect(optionalColumns(true)).toContain("agent");
    expect(optionalColumns(true)).not.toContain("client");
  });

  it("toggles a column on and off", () => {
    expect(toggleColumn(["client"], "price")).toEqual(["client", "price"]);
    expect(toggleColumn(["client", "price"], "price")).toEqual(["client"]);
  });

  it("exports the visible columns as they are", () => {
    expect(exportColumns(["client", "margin"])).toEqual(["client", "margin"]);
  });

  it("sorts text A to Z first and everything else biggest first", () => {
    expect(firstSortDir("client")).toBe("asc");
    expect(firstSortDir("title")).toBe("asc");
    expect(firstSortDir("price")).toBe("desc");
    expect(firstSortDir("created")).toBe("desc");
  });
});
