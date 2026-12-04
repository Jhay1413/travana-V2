import { describe, expect, it } from "vitest";
import { nextRowIdAfter, releasableSnoozeOverrides, withoutSnoozeOverride } from "./snooze-override";

const open = { id: "a", snoozed: false, status: "open" as const };
const snoozed = { id: "a", snoozed: true, status: "open" as const };

describe("releasableSnoozeOverrides", () => {
  const pending = { a: { snoozed: true, snoozeSettled: true } };

  it("is not released by a stale list that still has the row open", () => {
    expect(releasableSnoozeOverrides(pending, [open])).toEqual([]);
  });
  it("is released by a fresh list without the row", () => {
    expect(releasableSnoozeOverrides(pending, [{ ...open, id: "b" }])).toEqual(["a"]);
  });
  it("is released when the server shows it snoozed or closed", () => {
    expect(releasableSnoozeOverrides(pending, [snoozed])).toEqual(["a"]);
    expect(releasableSnoozeOverrides(pending, [{ ...open, status: "closed" as const }])).toEqual(["a"]);
  });
  it("is never released before the request succeeded", () => {
    expect(releasableSnoozeOverrides({ a: { snoozed: true } }, [])).toEqual([]);
  });
  it("releases an unsnooze only when the server shows it unsnoozed or gone", () => {
    const un = { a: { snoozed: false, snoozeSettled: true } };
    expect(releasableSnoozeOverrides(un, [snoozed])).toEqual([]);
    expect(releasableSnoozeOverrides(un, [open])).toEqual(["a"]);
    expect(releasableSnoozeOverrides(un, [])).toEqual(["a"]);
  });
  it("ignores entries with no snoozed override", () => {
    expect(releasableSnoozeOverrides({ a: {} }, [])).toEqual([]);
  });
});

describe("nextRowIdAfter", () => {
  it("picks the following row from the middle", () => {
    expect(nextRowIdAfter(["a", "b", "c"], "b")).toBe("c");
  });
  it("picks the previous row when it was last", () => {
    expect(nextRowIdAfter(["a", "b", "c"], "c")).toBe("b");
  });
  it("picks nothing when it was the only row or is absent", () => {
    expect(nextRowIdAfter(["a"], "a")).toBeNull();
    expect(nextRowIdAfter(["a"], "z")).toBeNull();
  });
});

describe("withoutSnoozeOverride (release on failure)", () => {
  it("restores the row by dropping the override and keeping optimistic messages", () => {
    const msg = { id: "m" } as never;
    const out = withoutSnoozeOverride({ a: { extraMessages: [msg], snoozed: true } }, "a");
    expect(out.a).toEqual({ extraMessages: [msg] });
  });
  it("returns the same object when there is nothing to drop", () => {
    const overlay: Record<string, { extraMessages: never[]; snoozed?: boolean }> = { a: { extraMessages: [] } };
    expect(withoutSnoozeOverride(overlay, "a")).toBe(overlay);
    expect(withoutSnoozeOverride(overlay, "zzz")).toBe(overlay);
  });
});
