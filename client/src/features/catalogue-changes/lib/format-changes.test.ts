import { describe, it, expect } from "vitest";
import { fieldLabel, formatUkWhen, summariseChanges } from "./format-changes";

describe("formatUkWhen", () => {
  it("shows UK summer time", () => {
    expect(formatUkWhen("2026-07-01T12:30:00.000Z")).toBe("1 Jul 2026, 13:30");
  });
  it("shows UK winter time", () => {
    expect(formatUkWhen("2026-12-15T14:05:00.000Z")).toBe("15 Dec 2026, 14:05");
  });
  it("uses a dash when there is no date", () => {
    expect(formatUkWhen(null)).toBe("—");
    expect(formatUkWhen("nonsense")).toBe("—");
  });
});

describe("fieldLabel", () => {
  it("turns column names into words", () => {
    expect(fieldLabel("country_name")).toBe("Country name");
    expect(fieldLabel("resorts_id")).toBe("Resort");
    expect(fieldLabel("type_id")).toBe("Type");
    expect(fieldLabel("name")).toBe("Name");
  });
});

describe("summariseChanges", () => {
  it("is empty for adds and deletes", () => {
    expect(summariseChanges({ action: "create", changedFields: null })).toBe("");
    expect(summariseChanges({ action: "delete", changedFields: null })).toBe("");
  });
  it("describes a before and after", () => {
    expect(summariseChanges({ action: "update", changedFields: { name: { from: "Old", to: "New" } } })).toBe('Name from "Old" to "New"');
  });
  it("shows empty values and relation changes plainly", () => {
    expect(
      summariseChanges({ action: "update", changedFields: { description: { from: null, to: "Nice" }, resorts_id: { from: "a", to: "b" } } }),
    ).toBe('Description from empty to "Nice"; Resort changed');
  });
  it("folds a long list", () => {
    const changedFields = Object.fromEntries(["a", "b", "c", "d", "e"].map((k) => [k, { from: 1, to: 2 }]));
    expect(summariseChanges({ action: "update", changedFields })).toBe("A from 1 to 2; B from 1 to 2; C from 1 to 2; +2 more");
  });
});
