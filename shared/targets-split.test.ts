import { describe, expect, it } from "vitest";
import { NO_SELLERS_MESSAGE, refusalMessage, splitMonth, splitYear } from "./targets-split";

const ann = { userId: "a", name: "Ann" };
const bob = { userId: "b", name: "Bob" };
const cy = { userId: "c", name: "Cy" };

describe("splitMonth", () => {
  it("shares equally in whole pounds", () => {
    const r = splitMonth(3000, [ann, bob, cy], {});
    expect(r).toMatchObject({ ok: true, amounts: { a: 1000, b: 1000, c: 1000 }, kept: [] });
  });

  it("leftover pounds go one each to the first people in name order", () => {
    const r = splitMonth(1000, [cy, ann, bob], {});
    expect(r.ok && r.amounts).toEqual({ a: 334, b: 333, c: 333 });
    const two = splitMonth(1001, [cy, ann, bob], {});
    expect(two.ok && two.amounts).toEqual({ a: 334, b: 334, c: 333 });
  });

  it("hand-set people keep their figure and the others share the rest", () => {
    const r = splitMonth(1000, [ann, bob, cy], { a: 700 });
    expect(r).toMatchObject({ ok: true, amounts: { a: 700, b: 150, c: 150 }, auto: ["b", "c"], kept: ["a"] });
  });

  it("a hand-set 0 is kept as 0", () => {
    const r = splitMonth(900, [ann, bob, cy], { a: 0 });
    expect(r.ok && r.amounts).toEqual({ a: 0, b: 450, c: 450 });
  });

  it("one seller gets the whole figure", () => {
    expect(splitMonth(1234, [ann], {})).toMatchObject({ ok: true, amounts: { a: 1234 } });
  });

  it("a month with a typed 0 gives everyone automatic 0", () => {
    expect(splitMonth(0, [ann, bob], {})).toMatchObject({ ok: true, amounts: { a: 0, b: 0 } });
  });

  it("refuses when the hand-set figures exceed the typed figure", () => {
    expect(splitMonth(500, [ann, bob], { a: 400, b: 300 })).toEqual({ ok: false, reason: "over", handTotal: 700 });
  });

  it("when everyone is hand-set the typed figure must equal their sum", () => {
    expect(splitMonth(800, [ann, bob], { a: 400, b: 300 })).toEqual({ ok: false, reason: "all-hand", handTotal: 700 });
    expect(splitMonth(700, [ann, bob], { a: 400, b: 300 })).toMatchObject({ ok: true, amounts: { a: 400, b: 300 } });
  });
});

describe("splitYear", () => {
  const hand = Array.from({ length: 12 }, () => ({}) as Record<string, number>);
  it("splits every month and reports which months were kept by hand", () => {
    const h = hand.map((m, i) => (i === 1 ? { a: 50 } : m));
    const r = splitYear(Array<number>(12).fill(100), [ann, bob], h);
    expect(r.ok && r.perSeller.a[1]).toBe(50);
    expect(r.ok && r.perSeller.b[1]).toBe(50);
    expect(r.ok && r.perSeller.a[0]).toBe(50);
    expect(r.ok && r.handMonths).toEqual({ a: [2], b: [] });
  });

  it("stops at the first month that cannot be split and names it", () => {
    const h = hand.map((m, i) => (i === 3 ? { a: 900 } : m));
    const r = splitYear(Array<number>(12).fill(100), [ann, bob], h);
    expect(r).toMatchObject({ ok: false, month: 4, reason: "over", handTotal: 900 });
    expect(!r.ok && r.message).toBe(refusalMessage(4, "over", 100, 900));
    expect(!r.ok && r.message).toContain("April");
    expect(!r.ok && r.message).toContain("£900");
    expect(!r.ok && r.message).toContain("£100");
  });
});

it("has the plain no-sellers message", () => {
  expect(NO_SELLERS_MESSAGE).toBe("Add someone who sells to this shop before setting its target.");
});

describe("people who no longer sell here (fixed)", () => {
  it("their figure stays and the sellers share only the rest", () => {
    const r = splitMonth(1000, [ann, bob], {}, 200);
    expect(r.ok && r.amounts).toEqual({ a: 400, b: 400 });
  });
  it("counts towards the refusal and towards the everyone-is-kept check", () => {
    expect(splitMonth(500, [ann], {}, 900)).toEqual({ ok: false, reason: "over", handTotal: 900 });
    expect(splitMonth(1000, [ann], { a: 400 }, 600)).toMatchObject({ ok: true, amounts: { a: 400 } });
    expect(splitMonth(1100, [ann], { a: 400 }, 600)).toEqual({ ok: false, reason: "all-hand", handTotal: 1000 });
  });
  it("splitYear passes them month by month", () => {
    const fixed = Array.from({ length: 12 }, (_, i) => (i === 0 ? 100 : 0));
    const r = splitYear(Array<number>(12).fill(300), [ann, bob], [], fixed);
    expect(r.ok && r.perSeller.a[0]).toBe(100);
    expect(r.ok && r.perSeller.a[1]).toBe(150);
  });
});
