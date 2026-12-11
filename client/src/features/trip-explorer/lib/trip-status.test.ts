import { describe, expect, it } from "vitest";
import { TRIP_STATUSES, TRIP_STATUS_LABELS } from "@shared/trip-explorer/trip-explorer.contract";
import {
  STATUS_COLOURS,
  isStatusOptionOn,
  selectedStatusChips,
  statusColours,
  statusKeys,
  statusLabel,
  statusLabelFor,
  statusOptions,
  toggleStatusOption,
} from "./trip-status";

describe("status maps", () => {
  it("has a colour and a label for every stored status", () => {
    for (const kind of ["enquiry", "quote", "booking"] as const) {
      for (const value of TRIP_STATUSES[kind]) {
        const key = `${kind}:${value}`;
        expect(STATUS_COLOURS[key], key).toBeDefined();
        expect(TRIP_STATUS_LABELS[key], key).toBeDefined();
      }
    }
  });

  it("labels from the contract and falls back to the stored value", () => {
    expect(statusLabel("quote:in_play")).toBe("In play");
    expect(statusLabel("quote:mystery")).toBe("mystery");
    expect(statusColours("quote:mystery")).toEqual(statusColours("booking:LOST"));
  });

  it("uses green for Booked and grey for the finished statuses", () => {
    expect(statusColours("booking:BOOKED")[1]).toBe("#047857");
    expect(statusColours("enquiry:EXPIRED")).toEqual(statusColours("quote:archived"));
  });
});

describe("status chips", () => {
  it("lists a kind's statuses in display order", () => {
    expect(statusKeys("booking")).toEqual(["booking:BOOKED", "booking:LOST"]);
    expect(statusOptions("quote").map((o) => o.label)).toEqual(["Quoted", "In play", "Lost", "Archived"]);
  });

  it("merges the three Lost statuses into one chip for everything", () => {
    const lost = statusOptions("all").filter((o) => o.label === "Lost");
    expect(lost).toHaveLength(1);
    expect(lost[0]?.keys).toEqual(["enquiry:LOST", "quote:lost", "booking:LOST"]);
  });

  it("toggles every status behind a chip together", () => {
    const lost = statusOptions("all").find((o) => o.label === "Lost");
    if (!lost) throw new Error("missing chip");
    const on = toggleStatusOption([], lost);
    expect(on).toEqual(lost.keys);
    expect(isStatusOptionOn(on, lost)).toBe(true);
    expect(toggleStatusOption(on, lost)).toEqual([]);
    expect(toggleStatusOption(["enquiry:LOST"], lost)).toEqual(lost.keys);
  });

  it("counts a merged chip once", () => {
    const lost = statusOptions("all").find((o) => o.label === "Lost");
    if (!lost) throw new Error("missing chip");
    expect(selectedStatusChips("all", lost.keys)).toBe(1);
    expect(selectedStatusChips("all", [...lost.keys, "booking:BOOKED"])).toBe(2);
  });
});

describe("status label for the current kind", () => {
  it("is plain when one kind is showing and names the kind only for all", () => {
    expect(statusLabelFor("quote:lost", "quote")).toBe("Lost");
    expect(statusLabelFor("booking:LOST", "booking")).toBe("Lost");
    expect(statusLabelFor("quote:lost", "all")).toBe("Lost (quote)");
    expect(statusLabelFor("booking:LOST", "all")).toBe("Lost (booking)");
    expect(statusLabelFor("enquiry:LOST", "all")).toBe("Lost (enquiry)");
    expect(statusLabelFor("quote:quoted", "all")).toBe("Quoted");
  });
});
