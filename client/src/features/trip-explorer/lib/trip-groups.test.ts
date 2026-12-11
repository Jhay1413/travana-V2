import { describe, expect, it } from "vitest";
import type { TripGroup } from "@shared/trip-explorer/trip-explorer.contract";
import { buildTableRows, fallbackLabel, groupKeyOf } from "./trip-groups";
import { tripRow } from "./trip-test-data";

const group = (key: string, label: string, count: number, price: number, profit: number): TripGroup => ({
  key, label, count, price, profit, guests: 0, pricedCount: count,
});

describe("group-row insertion", () => {
  const rows = [
    tripRow({ id: "booking:1", status: "booking:BOOKED" }),
    tripRow({ id: "booking:2", status: "booking:BOOKED" }),
    tripRow({ id: "quote:3", kind: "quote", status: "quote:quoted" }),
  ];
  const groups = [group("booking:BOOKED", "Booked", 5, 12000, 900), group("quote:quoted", "Quoted", 1, 500, 40)];

  it("adds no header rows when not grouped", () => {
    const out = buildTableRows(rows, groups, "none");
    expect(out.every((r) => r.type === "item")).toBe(true);
    expect(out).toHaveLength(3);
  });

  it("inserts a header where each group starts, with the group's totals", () => {
    const out = buildTableRows(rows, groups, "status");
    expect(out.map((r) => r.type)).toEqual(["group", "item", "item", "group", "item"]);
    expect(out[0]).toEqual({ type: "group", key: "booking:BOOKED", label: "Booked", count: "5 items", totals: "£12,000 · £900 profit" });
    expect(out[3]).toMatchObject({ label: "Quoted", count: "1 item" });
  });

  it("repeats the header for a group that continues on the next page", () => {
    const page2 = [tripRow({ id: "booking:9", status: "booking:BOOKED" })];
    const out = buildTableRows(page2, groups, "status");
    expect(out[0]).toMatchObject({ type: "group", label: "Booked", count: "5 items" });
  });

  it("copes with a group the summary did not return", () => {
    const out = buildTableRows(rows.slice(0, 1), [], "status");
    expect(out[0]).toMatchObject({ type: "group", label: "Booked", count: "", totals: "" });
  });

  it("labels the empty group the way the server does", () => {
    const out = buildTableRows([tripRow({ destination: null })], [], "destination");
    expect(out[0]).toMatchObject({ type: "group", label: "No destination" });
  });
});

describe("group keys", () => {
  const row = tripRow({ agentId: "u9", travelDate: "2027-03-14", destination: "Dubai" });

  it("reads the key the server groups by", () => {
    expect(groupKeyOf(row, "status")).toBe("booking:BOOKED");
    expect(groupKeyOf(row, "kind")).toBe("booking");
    expect(groupKeyOf(row, "agent")).toBe("u9");
    expect(groupKeyOf(row, "month")).toBe("2027-03");
    expect(groupKeyOf(row, "destination")).toBe("Dubai");
  });

  it("uses the empty key for a missing value", () => {
    const bare = tripRow({ agentId: null, travelDate: null, destination: null });
    expect(groupKeyOf(bare, "agent")).toBe("");
    expect(groupKeyOf(bare, "month")).toBe("");
    expect(groupKeyOf(bare, "destination")).toBe("");
  });
});

describe("fallback labels while the summary loads", () => {
  const agentNames = new Map([["u1", "James Love"]]);
  it("use the server's wording for empty groups", () => {
    expect(fallbackLabel("", "agent")).toBe("Unassigned");
    expect(fallbackLabel("", "month")).toBe("No travel date");
    expect(fallbackLabel("", "destination")).toBe("No destination");
  });

  it("show the agent's name from the options, never the raw id", () => {
    expect(fallbackLabel("u1", "agent", { kind: "all", agentNames })).toBe("James Love");
    expect(fallbackLabel("u-unknown-123", "agent", { kind: "all", agentNames })).toBe("Unassigned");
  });

  it("read plain 'Lost' for one kind and 'Lost (quote)' for all", () => {
    expect(fallbackLabel("quote:lost", "status", { kind: "quote", agentNames })).toBe("Lost");
    expect(fallbackLabel("quote:lost", "status", { kind: "all", agentNames })).toBe("Lost (quote)");
  });

  it("is used for header rows when the summary has no group yet", () => {
    const out = buildTableRows([tripRow({ agentId: "u1" }), tripRow({ id: "booking:2", agentId: null })], [], "agent", { kind: "all", agentNames });
    expect(out.filter((r) => r.type === "group").map((r) => (r.type === "group" ? r.label : ""))).toEqual(["James Love", "Unassigned"]);
  });
});
