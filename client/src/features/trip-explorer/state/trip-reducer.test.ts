import { describe, expect, it } from "vitest";
import { EMPTY_TRIP_FILTERS } from "@shared/trip-explorer/trip-explorer.contract";
import { tripRow } from "../lib/trip-test-data";
import { initialTripState, selectedIds, selectedTransactionIds, tripReducer, type TripState } from "./trip-reducer";

const start = (): TripState => initialTripState("table");

describe("trip reducer", () => {
  it("starts with newest first, no filters, page 1", () => {
    const s = start();
    expect(s).toMatchObject({ sort: "created", dir: "desc", groupBy: "none", page: 1, layout: "table" });
    expect(s.filters).toEqual(EMPTY_TRIP_FILTERS);
  });

  it("goes back to page 1 and drops the message when a filter changes", () => {
    let s: TripState = { ...start(), page: 3, message: { text: "hi", tone: "success" } };
    s = tripReducer(s, { type: "patchFilters", patch: { travel: "next30" } });
    expect(s.page).toBe(1);
    expect(s.message).toBeNull();
    expect(s.filters.travel).toBe("next30");
  });

  it("clears the statuses when the section changes", () => {
    let s = tripReducer(start(), { type: "patchFilters", patch: { statuses: ["quote:quoted"] } });
    s = tripReducer(s, { type: "setKind", kind: "booking" });
    expect(s.filters.kind).toBe("booking");
    expect(s.filters.statuses).toEqual([]);
  });

  it("clear all keeps the section but resets the rest, including search", () => {
    let s = tripReducer(start(), { type: "setKind", kind: "quote" });
    s = tripReducer(s, { type: "patchFilters", patch: { q: "abc", priceMin: 10, agentIds: ["u1"] } });
    s = tripReducer(s, { type: "clearAll" });
    expect(s.filters).toEqual({ ...EMPTY_TRIP_FILTERS, kind: "quote" });
  });

  it("sorting a new column starts with its natural direction, clicking again flips it", () => {
    let s = tripReducer(start(), { type: "sortBy", key: "client" });
    expect([s.sort, s.dir]).toEqual(["client", "asc"]);
    s = tripReducer(s, { type: "sortBy", key: "client" });
    expect(s.dir).toBe("desc");
    s = tripReducer(s, { type: "sortBy", key: "price" });
    expect([s.sort, s.dir]).toEqual(["price", "desc"]);
  });

  it("never goes below page 1", () => {
    expect(tripReducer(start(), { type: "setPage", page: -2 }).page).toBe(1);
  });

  it("keeps the selection across pages and filter changes", () => {
    const a = tripRow({ id: "booking:a", transactionId: "t1" });
    const b = tripRow({ id: "booking:b", transactionId: "t1" });
    const c = tripRow({ id: "quote:c", kind: "quote", transactionId: "t2" });
    let s = tripReducer(start(), { type: "toggleSelect", row: a });
    s = tripReducer(s, { type: "setPage", page: 2 });
    s = tripReducer(s, { type: "patchFilters", patch: { created: "last7" } });
    s = tripReducer(s, { type: "selectMany", rows: [b, c], on: true });
    expect(selectedIds(s).sort()).toEqual(["booking:a", "booking:b", "quote:c"]);
    expect(selectedTransactionIds(s).sort()).toEqual(["t1", "t2"]);
    s = tripReducer(s, { type: "selectMany", rows: [b], on: false });
    expect(selectedIds(s).sort()).toEqual(["booking:a", "quote:c"]);
    s = tripReducer(s, { type: "toggleSelect", row: a });
    expect(selectedIds(s)).toEqual(["quote:c"]);
    s = tripReducer(s, { type: "clearSelection" });
    expect(selectedIds(s)).toEqual([]);
  });

  it("opens and closes the detail panel without touching the selection", () => {
    const row = tripRow();
    let s = tripReducer(start(), { type: "openDetail", row });
    expect(s.detail).toBe(row);
    s = tripReducer(s, { type: "closeDetail" });
    expect(s.detail).toBeNull();
  });

  it("changing layout or grouping returns to page 1", () => {
    const s = { ...start(), page: 4 };
    expect(tripReducer(s, { type: "setLayout", layout: "cards" })).toMatchObject({ layout: "cards", page: 1 });
    expect(tripReducer(s, { type: "setGroupBy", groupBy: "month" })).toMatchObject({ groupBy: "month", page: 1 });
  });
});

describe("search box restarts (filters replaced as a whole)", () => {
  it("bumps the epoch for a saved view / preset and for Clear all, but not for a normal patch or section change", () => {
    let s = start();
    s = tripReducer(s, { type: "patchFilters", patch: { q: "spain" } });
    s = tripReducer(s, { type: "setKind", kind: "quote" });
    expect(s.filtersEpoch).toBe(0);
    s = tripReducer(s, { type: "replaceFilters", filters: { ...EMPTY_TRIP_FILTERS, kind: "booking" } });
    expect(s.filtersEpoch).toBe(1);
    expect(s.filters.q).toBe("");
    s = tripReducer(s, { type: "clearAll" });
    expect(s.filtersEpoch).toBe(2);
  });
});

describe("restoring the saved layout", () => {
  it("switches layout without touching the filters, and does nothing when it is already shown", () => {
    const s = { ...start(), page: 4 };
    const same = tripReducer(s, { type: "restoreLayout", layout: "table" });
    expect(same).toBe(s);
    const board = tripReducer(s, { type: "restoreLayout", layout: "board" });
    expect(board).toMatchObject({ layout: "board", page: 1 });
    expect(board.filters).toBe(s.filters);
  });
});
