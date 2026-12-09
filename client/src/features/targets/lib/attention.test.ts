import { describe, expect, it } from "vitest";
import { buildAttention } from "./attention";
import { DEC, flat, gridRow, series } from "./grid-test-data";

// Pace in December at 25%: 11.25 months of the target.
const behind = (key: string, ratio: number, kind: "agent" | "shop" = "agent") =>
  gridRow({ key, kind, name: key, profit: series({ target: flat(1000), actual: flat((11250 * ratio) / 12) }) });

describe("buildAttention", () => {
  it("lists people behind pace by more than 5%, with the rounded gap", () => {
    const items = buildAttention([behind("slow", 0.8), behind("ok", 0.96), behind("ahead", 1.2)], [], 2027, DEC);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "behind", tag: "!", title: "slow is 20% behind pace" });
    expect(items[0].text).toBe("Profit £9,000 so far against £11,250 expected by today.");
  });

  it("includes shops and leaves out rows with no profit target", () => {
    const none = gridRow({ key: "none", profit: series({ actual: flat(1) }) });
    const items = buildAttention([behind("shop1", 0.5, "shop"), none], [], 2027, DEC);
    expect(items.map((i) => i.key)).toEqual(["behind|shop1"]);
  });

  it("lists only next-year profit targets still missing: a bookings target cannot be set, so it is never listed", () => {
    const next = [
      gridRow({ key: "a", name: "Ann", profit: series({ target: flat(1) }) }),
      gridRow({ key: "b", name: "Bea" }),
      gridRow({ key: "c", name: "Cy", profit: series({ target: flat(1) }), bookings: series({ target: flat(1) }) }),
    ];
    const items = buildAttention([], next, 2027, DEC);
    expect(items.map((i) => i.title)).toEqual(["Bea: 2027 profit target not set"]);
    const noBookings = [gridRow({ key: "a", name: "Ann", profit: series({ target: flat(1) }), bookings: series() })];
    expect(buildAttention([], noBookings, 2027, DEC)).toEqual([]);
    expect(items[0]).toMatchObject({ kind: "unset", tag: "+", text: "Set these before 1 January so the month view starts tracking." });
  });

  it("puts behind-pace items first and stops at six", () => {
    const thisRows = Array.from({ length: 5 }, (_, i) => behind(`p${i}`, 0.5));
    const next = [gridRow({ key: "x", name: "X" }), gridRow({ key: "y", name: "Y" })];
    const items = buildAttention(thisRows, next, 2027, DEC);
    expect(items).toHaveLength(6);
    expect(items.slice(0, 5).every((i) => i.kind === "behind")).toBe(true);
    expect(items[5].title).toContain("X:");
  });
});

describe("legacy shop target that differs from its agents' total", () => {
  const sellers = [{ userId: "u-a", name: "Ann" }, { userId: "u-b", name: "Bob" }];
  const shopRow = (target: number[]) => gridRow({ key: "s", kind: "shop", branchId: "b1", name: "Houghton", sellers, profit: series({ target }) });
  const a = gridRow({ key: "a", branchId: "b1", userId: "u-a", profit: series({ target: flat(400) }) });
  const b = gridRow({ key: "b", branchId: "b1", userId: "u-b", profit: series({ target: flat(300) }) });
  const leaver = gridRow({ key: "l", branchId: "b1", userId: "u-l", profit: series({ target: flat(100) }) }); // no longer sells but still holds a target: counted

  it("lists the stored figure and the agents' total, and says what to do; nothing else is changed", () => {
    const rows = [shopRow(flat(1000)), a, b, leaver];
    const items = buildAttention(rows, [], 2027, DEC).filter((i) => i.kind === "mismatch");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "mismatch",
      title: "Houghton: target £12,000 differs from its agents' total £9,600.",
      text: "Open the shop and save to share it out.",
    });
  });

  it("is silent when the shop equals the sum of its sellers, month by month", () => {
    const mism = (rows: Parameters<typeof buildAttention>[0]) => buildAttention(rows, [], 2027, DEC).filter((i) => i.kind === "mismatch");
    expect(mism([shopRow(flat(700)), a, b])).toEqual([]);
    // same year total, different months: still a mismatch
    const swapped = shopRow([...flat(700).slice(0, 10), 800, 600]);
    expect(mism([swapped, a, b])).toHaveLength(1);
  });

  it("names the year for next year's rows and ignores shops with no target", () => {
    const items = buildAttention([], [shopRow(flat(1000)), a, b, gridRow({ key: "x", kind: "shop", branchId: "b9", sellers })], 2027, DEC);
    expect(items.map((i) => i.title)).toContain("Houghton: 2027 target £12,000 differs from its agents' total £8,400.");
    expect(items.filter((i) => i.kind === "mismatch")).toHaveLength(1);
  });

  it("goes after behind-pace items and before unset ones", () => {
    const next = [gridRow({ key: "n", name: "Nobody" })];
    const kinds = buildAttention([shopRow(flat(1000)), a, b], next, 2027, DEC).map((i) => i.kind);
    expect(kinds.indexOf("mismatch")).toBeLessThan(kinds.indexOf("unset"));
  });
});
