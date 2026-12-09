import { describe, expect, it } from "vitest";
import type { GridRow } from "../types";
import { isBreakEvenOnlyChange, markSaved, breakEvenCheckText, hasBreakEven, withBreakEvenAnnual, withBreakEvenMonth, bookingsInfo, canUndoOverride, hasOverrideTools, MAX_NOTE, ownFigureText, resolveEditor, buildSaveInput, checkText, editorFor, editorHead, initialRow, shopTargetChips, total, withAnnual, withMonth, withSplit } from "./editor";
import { flat, gridRow, series, zeros } from "./grid-test-data";
import { seasonalSplit, shapedSplit } from "./splits";

const agent = gridRow({ key: "james", name: "James Love", profit: series({ target: flat(1000), stretchPercent: 15 }) });

describe("editorFor", () => {
  it("loads the saved months, stretch and measure", () => {
    const s = editorFor(agent, "profit", 2027);
    expect(s).toMatchObject({ key: "james", metric: "profit", year: 2027, split: "seasonal", stretch: 15 });
    expect(s.months).toEqual(flat(1000));
    expect(s.months).not.toBe(agent.profit.target);
  });
  it("starts blank with the default stretch when nothing is saved", () => {
    const s = editorFor(gridRow({ key: "nobody" }), "profit", 2027);
    expect(s.months).toEqual(zeros());
    expect(s.stretch).toBe(10);
  });
  it("loads homeworker bonuses as text, blank when null", () => {
    const hw = gridRow({ key: "p", kind: "homeworker", bonus: { atTarget: 2, atStretch: null } });
    expect(editorFor(hw, "profit", 2027)).toMatchObject({ bonus1: "2", bonus2: "" });
    expect(editorFor(agent, "profit", 2027)).toMatchObject({ bonus1: "", bonus2: "" });
  });
});

describe("initialRow", () => {
  it("is the first agent, else the first row", () => {
    const shop = gridRow({ key: "s", kind: "shop" });
    const hw = gridRow({ key: "h", kind: "homeworker" });
    expect(initialRow([shop, agent, hw])?.key).toBe("james");
    expect(initialRow([shop, hw])?.key).toBe("s");
    expect(initialRow([])).toBeUndefined();
  });
});

describe("splitting", () => {
  const blank = editorFor(gridRow({ key: "blank" }), "profit", 2027);

  it("re-splits the year target in the current mode", () => {
    expect(withAnnual(blank, 12000, undefined).months).toEqual(seasonalSplit(12000));
    expect(withAnnual({ ...blank, split: "even" }, 1200, undefined).months).toEqual(flat(100));
  });

  it("By season and Evenly keep the total", () => {
    const s = editorFor(agent, "profit", 2027);
    expect(total(withSplit(s, "even", undefined))).toBe(12000);
    expect(withSplit(s, "even", undefined).split).toBe("even");
    expect(total(withSplit(s, "seasonal", undefined))).toBe(12000);
  });

  it("Last year +10% scales the total and follows last year's actual months", () => {
    const prev = gridRow({ key: "james", profit: series({ actual: [...Array(11).fill(100), 200] }) });
    const s = withSplit(editorFor(agent, "profit", 2027), "last", prev);
    expect(total(s)).toBe(13200);
    expect(s.months.slice(0, 11)).toEqual(Array(11).fill(1015));
    expect(s.months[11]).toBe(2035);
  });

  it("Last year falls back to last year's target, then to the seasonal shape", () => {
    const base = editorFor(agent, "profit", 2027);
    const prevTarget = gridRow({ key: "james", profit: series({ target: [...Array(11).fill(100), 200] }) });
    expect(withSplit(base, "last", prevTarget).months[11]).toBe(2035);
    expect(withSplit(base, "last", undefined).months).toEqual(seasonalSplit(13200));
  });

  it("typing a year target digit by digit in last mode gives the last-year shape, same as pasting", () => {
    const prev = gridRow({ key: "james", profit: series({ actual: [...Array(11).fill(100), 200] }) });
    let s = withSplit(editorFor(agent, "profit", 2027), "last", prev);
    for (const n of [7, 79, 792, 7920]) s = withAnnual(s, n, prev);
    const pasted = withAnnual(withSplit(editorFor(agent, "profit", 2027), "last", prev), 7920, prev);
    expect(s.months).toEqual(pasted.months);
    expect(total(s)).toBe(7920);
    expect(s.months[0]).toBeGreaterThan(0);
    expect(s.months).toEqual(shapedSplit(7920, [...Array(11).fill(100), 200]));
  });

  it("last mode with no last year falls back to the seasonal shape while typing", () => {
    let s = withSplit(editorFor(gridRow({ key: "blank" }), "profit", 2027), "last", undefined);
    for (const n of [4, 40, 400]) s = withAnnual(s, n, undefined);
    expect(s.months).toEqual(seasonalSplit(400));
  });

  it("even and seasonal are keystroke-safe", () => {
    for (const split of ["even", "seasonal"] as const) {
      let s = { ...editorFor(agent, "profit", 2027), split };
      for (const n of [4, 40, 400, 4000, 40000]) s = withAnnual(s, n, undefined);
      expect(s.months).toEqual(withAnnual({ ...editorFor(agent, "profit", 2027), split }, 40000, undefined).months);
    }
  });

  it("edits one month", () => {
    const s = withMonth(editorFor(agent, "profit", 2027), 2, 5);
    expect(s.months[2]).toBe(5);
    expect(total(s)).toBe(11005);
  });
});

describe("checkText", () => {
  const shop = gridRow({ key: "shop", kind: "shop", branchId: "b1", name: "Houghton shop", profit: series({ target: flat(1000) }) });
  const a1 = gridRow({ key: "a1", branchId: "b1", profit: series({ target: flat(400) }) });
  const a2 = gridRow({ key: "a2", branchId: "b1", profit: series({ target: flat(300) }) });
  const other = gridRow({ key: "a3", branchId: "b2", profit: series({ target: flat(9999) }) });

  it("gives the total and the stretch figure", () => {
    expect(checkText(editorFor(agent, "profit", 2027))).toBe("Months add up to £12,000. Stretch target: £13,800.");
  });
  it("leaves out the stretch figure when stretch is 0", () => {
    expect(checkText({ ...editorFor(agent, "profit", 2027), stretch: 0 })).toBe("Months add up to £12,000.");
  });
  it("no longer compares a shop with its agents' targets: the preview replaces that sentence", () => {
    expect(checkText(editorFor(shop, "profit", 2027))).toBe("Months add up to £12,000. Stretch target: £13,200.");
  });
});

describe("bookingsInfo: the read-only bookings target under the year target", () => {
  const avg = (profitPerBooking: number | null, bookingsCounted = 40) => ({ profitPerBooking, bookingsCounted, profitTotal: (profitPerBooking ?? 0) * bookingsCounted, from: "2025-12-09", to: "2026-12-08" });
  const row = (a: ReturnType<typeof avg>) => gridRow({ key: "r", profit: series({ target: flat(1250) }), bookings: { ...series(), average: a } });

  it("shows the bookings target, its working and recalculates as the months change", () => {
    const r = row(avg(150));
    const s = editorFor(r, "profit", 2027);
    expect(bookingsInfo(s, r)).toBe("Bookings target: 100 — £15,000 ÷ £150 average profit per booking (last 12 months)");
    expect(bookingsInfo(withAnnual(s, 30000, undefined), r)).toBe("Bookings target: 200 — £30,000 ÷ £150 average profit per booking (last 12 months)");
    expect(bookingsInfo(withMonth({ ...s, months: zeros() }, 0, 151), r)).toBe("Bookings target: 2 — £151 ÷ £150 average profit per booking (last 12 months)");
  });

  it("asks for a profit target when there is nothing to work out yet", () => {
    const r = row(avg(150));
    expect(bookingsInfo({ ...editorFor(r, "profit", 2027), months: zeros() }, r)).toBe("Bookings target: enter a profit target to see it.");
  });

  it("says why there is no bookings target when there is no usable average", () => {
    const none = row(avg(null, 0));
    expect(bookingsInfo(editorFor(none, "profit", 2027), none)).toBe("No bookings target yet: no bookings in the last 12 months to work out an average.");
    const zero = row(avg(null, 3));
    expect(bookingsInfo(editorFor(zero, "profit", 2027), zero)).toBe("No bookings target yet: the average profit per booking over the last 12 months is not above zero.");
  });

  it("is empty for a row the server sent no average for", () => {
    const r = gridRow({ key: "r" });
    expect(bookingsInfo(editorFor(r, "profit", 2027), r)).toBe("");
  });
});

describe("labels", () => {
  it("heads the editor and lists a shop's profit target and its worked-out bookings target", () => {
    expect(editorHead(agent, editorFor(agent, "profit", 2027))).toBe("James Love · profit · 2027");
    const shop = gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000) }), bookings: { ...series({ target: flat(7) }), yearTarget: 80 } });
    expect(shopTargetChips(shop)).toEqual([
      { metric: "profit", set: true, label: "Profit: £12,000" },
      { metric: "bookings", set: true, label: "Bookings: 80 bookings" },
      { metric: "breakEven", set: false, label: "Break-even: not set" },
    ]);
    expect(shopTargetChips({ ...shop, breakEven: [...flat(8333).slice(0, 11), 8337] })[2]).toEqual({ metric: "breakEven", set: true, label: "Break-even: £100,000" });
  });
  it("a shop chip says 'no bookings target yet' without an average, 'not set' without a profit target", () => {
    const noAvg = gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000) }), bookings: { ...series(), average: { profitPerBooking: null, bookingsCounted: 0, profitTotal: 0, from: "a", to: "b" } } });
    expect(shopTargetChips(noAvg)[1]).toEqual({ metric: "bookings", set: false, label: "Bookings: no bookings target yet" });
    expect(shopTargetChips(gridRow({ key: "s", kind: "shop" }))[1].label).toBe("Bookings: not set");
  });
});

describe("buildSaveInput", () => {
  it("builds an agent save with the user id", () => {
    const r = buildSaveInput(editorFor(agent, "profit", 2027), agent);
    expect(r).toEqual({
      ok: true,
      input: { year: 2027, metric: "profit", kind: "agent", branchId: "b1", userId: "u-james", months: flat(1000), stretchPercent: 15 },
    });
  });

  it("leaves the user id off a shop and bonuses off a non-homeworker", () => {
    const shop = gridRow({ key: "s", kind: "shop" });
    const r = buildSaveInput(editorFor(shop, "profit", 2027), shop);
    expect(r.ok && r.input).not.toHaveProperty("userId");
    expect(r.ok && r.input).not.toHaveProperty("bonusAtTarget");
  });

  it("sends homeworker bonuses, blank as null", () => {
    const hw = gridRow({ key: "h", kind: "homeworker" });
    const s = { ...editorFor(hw, "profit", 2027), bonus1: "2", bonus2: "" };
    const r = buildSaveInput(s, hw);
    expect(r.ok && r.input).toMatchObject({ kind: "homeworker", userId: "u-h", bonusAtTarget: 2, bonusAtStretch: null });
  });

  it("refuses a bad bonus or stretch", () => {
    const hw = gridRow({ key: "h", kind: "homeworker" });
    expect(buildSaveInput({ ...editorFor(hw, "profit", 2027), bonus1: "abc" }, hw).ok).toBe(false);
    expect(buildSaveInput({ ...editorFor(hw, "profit", 2027), bonus2: "150" }, hw).ok).toBe(false);
    expect(buildSaveInput({ ...editorFor(agent, "profit", 2027), stretch: 201 }, agent)).toEqual({ ok: false, message: "Stretch must be between 0 and 200." });
    expect(buildSaveInput({ ...editorFor(agent, "profit", 2027), stretch: 200 }, agent).ok).toBe(true);
  });
});

describe("homeworker override note and undo", () => {
  const override = (over: Partial<NonNullable<GridRow["profit"]["override"]>> = {}) => ({ isOverridden: true, selfTotal: 2100, selfMonths: flat(175), note: "Agreed in May", ...over });
  const hw = (o?: GridRow["profit"]["override"]) => gridRow({ key: "h", kind: "homeworker", profit: series({ target: flat(250), ...(o ? { override: o } : {}) }) });

  it("loads the saved note for a homeworker's profit row, blank otherwise", () => {
    expect(editorFor(hw(override()), "profit", 2027).note).toBe("Agreed in May");
    expect(editorFor(hw(override({ note: null })), "profit", 2027).note).toBe("");
    expect(editorFor(hw(override()), "bookings", 2027).note).toBe("");
    expect(editorFor(agent, "profit", 2027).note).toBe("");
  });

  it("note tools exist for homeworker + profit only", () => {
    expect(hasOverrideTools(hw(override()), "profit")).toBe(true);
    expect(hasOverrideTools(hw(override()), "bookings")).toBe(false);
    expect(hasOverrideTools(agent, "profit")).toBe(false);
  });

  it("sends the trimmed note with a homeworker profit save, and never for other rows or bookings", () => {
    const row = hw(override());
    const s = { ...editorFor(row, "profit", 2027), note: "  Raised  " };
    expect(buildSaveInput(s, row)).toMatchObject({ ok: true, input: { note: "Raised" } });
    expect(buildSaveInput({ ...s, note: "" }, row)).toMatchObject({ ok: true, input: { note: "" } });
    const ag = buildSaveInput(editorFor(agent, "profit", 2027), agent);
    expect(ag.ok && ag.input).not.toHaveProperty("note");
  });

  it("sends the note only when the box differs from the loaded note", () => {
    const row = hw(override());
    const untouched = buildSaveInput(editorFor(row, "profit", 2027), row);
    expect(untouched.ok && untouched.input).not.toHaveProperty("note");
    const spaces = buildSaveInput({ ...editorFor(row, "profit", 2027), note: "  Agreed in May  " }, row);
    expect(spaces.ok && spaces.input).not.toHaveProperty("note");
    const edited = buildSaveInput({ ...editorFor(row, "profit", 2027), note: "Agreed in June" }, row);
    expect(edited.ok && edited.input).toMatchObject({ note: "Agreed in June" });
    // A note-only change (months as loaded) still builds a save.
    expect(edited.ok && edited.input.months).toEqual(flat(250));
  });

  it("measures the 500-character limit after trimming", () => {
    const row = hw(override());
    const ok = buildSaveInput({ ...editorFor(row, "profit", 2027), note: "  " + "x".repeat(MAX_NOTE) + "  " }, row);
    expect(ok.ok).toBe(true);
  });

  it("refuses a note longer than the limit", () => {
    const row = hw(override());
    const r = buildSaveInput({ ...editorFor(row, "profit", 2027), note: "x".repeat(MAX_NOTE + 1) }, row);
    expect(r).toEqual({ ok: false, message: "The note must be 500 characters or fewer." });
  });

  it("offers undo only while an override differs and they have their own figure", () => {
    expect(canUndoOverride(hw(override()), "profit")).toBe(true);
    expect(canUndoOverride(hw(override({ isOverridden: false })), "profit")).toBe(false);
    expect(canUndoOverride(hw(override({ selfTotal: null, selfMonths: null })), "profit")).toBe(false);
    expect(canUndoOverride(hw(override()), "bookings")).toBe(false);
    expect(canUndoOverride(hw(), "profit")).toBe(false);
    expect(canUndoOverride(agent, "profit")).toBe(false);
  });

  it("states their own figure when they have one", () => {
    expect(ownFigureText(hw(override()), "profit")).toBe("Their own target: £2,100");
    expect(ownFigureText(hw(override({ selfTotal: null })), "profit")).toBeNull();
    expect(ownFigureText(hw(override()), "bookings")).toBeNull();
    expect(ownFigureText(agent, "profit")).toBeNull();
  });
});

describe("resolveEditor", () => {
  const cur = editorFor(agent, "profit", 2027);
  const fallback = editorFor(gridRow({ key: "other" }), "profit", 2027);
  it("keeps the edited row while it exists", () => {
    expect(resolveEditor(cur, () => [agent], fallback)).toBe(cur);
  });
  it("falls back to the default row when the edited row has gone", () => {
    expect(resolveEditor(cur, () => [gridRow({ key: "other" })], fallback)).toBe(fallback);
  });
  it("uses the default when nothing is being edited", () => {
    expect(resolveEditor(null, () => [], fallback)).toBe(fallback);
  });
});

import { hasHandSetMonths, previewLine, shopPreview } from "./editor";

describe("shopPreview: what saving a shop figure would do", () => {
  const sellers = [{ userId: "u-b", name: "Bob" }, { userId: "u-a", name: "Ann" }, { userId: "u-c", name: "Cy" }];
  const shop = gridRow({ key: "s", kind: "shop", branchId: "b1", sellers, profit: series({ target: flat(1000) }) });
  const agentOf = (id: string, over: Partial<GridRow["profit"]> = {}) => gridRow({ key: id, branchId: "b1", userId: `u-${id}`, profit: series({ target: flat(400), ...over }) });
  const rows = [shop, agentOf("a"), agentOf("b"), agentOf("c")];
  const state = (months: number[]) => ({ ...editorFor(shop, "profit", 2027), months });

  it("shows each seller's year after an equal split", () => {
    const p = shopPreview(state(flat(900)), shop, rows);
    expect(p?.refusal).toBeNull();
    expect(p?.sellers.map(previewLine)).toEqual(["Bob £3,600", "Ann £3,600", "Cy £3,600"]);
  });

  it("recalculates live as the months change; leftover pounds go to the first names", () => {
    const p = shopPreview(state([1000, ...Array<number>(11).fill(0)]), shop, rows);
    const jan = Object.fromEntries((p?.sellers ?? []).map((s) => [s.name, s.months[0]]));
    expect(jan).toEqual({ Ann: 334, Bob: 333, Cy: 333 });
  });

  it("keeps hand-set months and says so; the rest is shared between the others", () => {
    const withHand = [shop, agentOf("a", { handSetMonths: [1], target: [700, ...Array<number>(11).fill(0)] }), agentOf("b"), agentOf("c")];
    const p = shopPreview(state([1000, ...Array<number>(11).fill(0)]), shop, withHand);
    expect(p?.sellers.find((s) => s.name === "Ann")).toMatchObject({ months: expect.arrayContaining([700]), handMonths: [1], total: 700 });
    expect(previewLine(p?.sellers.find((s) => s.name === "Ann") as never)).toBe("Ann £700 (set by hand, kept)");
    expect(p?.sellers.find((s) => s.name === "Bob")?.months[0]).toBe(150);
  });

  it("refuses with the plain message when hand-set figures exceed the typed figure (Save must be disabled)", () => {
    const withHand = [shop, agentOf("a", { handSetMonths: [3], target: flat(900) }), agentOf("b", { handSetMonths: [3], target: flat(400) }), agentOf("c")];
    const p = shopPreview(state(flat(1000)), shop, withHand);
    expect(p?.refusal).toContain("March");
    expect(p?.refusal).toContain("£1,300");
    expect(p?.sellers).toEqual([]);
  });

  it("refuses a shop with no sellers", () => {
    const empty = gridRow({ key: "e", kind: "shop", sellers: [] });
    expect(shopPreview(editorFor(empty, "profit", 2027), empty, [empty])?.refusal).toBe("Add someone who sells to this shop before setting its target.");
  });

  it("is null for agents and homeworkers", () => {
    expect(shopPreview(editorFor(agent, "profit", 2027), agent, [agent])).toBeNull();
  });

  it("an agent is marked when any month is set by hand", () => {
    expect(hasHandSetMonths(agentOf("a", { handSetMonths: [2] }))).toBe(true);
    expect(hasHandSetMonths(agentOf("a", { handSetMonths: [] }))).toBe(false);
    expect(hasHandSetMonths(shop)).toBe(false);
  });
});

import { previewKeptLine } from "./editor";

describe("shopPreview: people who no longer sell here are kept", () => {
  const shop = gridRow({ key: "s", kind: "shop", branchId: "b1", sellers: [{ userId: "u-a", name: "Ann" }], profit: series({ target: flat(1000) }) });
  const ann = gridRow({ key: "a", branchId: "b1", userId: "u-a", profit: series({ target: flat(1000) }) });
  const gone = gridRow({ key: "g", name: "Leo Leaver", branchId: "b1", userId: "u-g", profit: series({ target: flat(200) }) });
  const state = (months: number[]) => ({ ...editorFor(shop, "profit", 2027), months });

  it("lists them, shares only the rest between sellers, so the numbers reconcile", () => {
    const p = shopPreview(state(flat(1000)), shop, [shop, ann, gone]);
    expect(p?.kept.map(previewKeptLine)).toEqual(["Leo Leaver £2,400 (no longer sells here, kept)"]);
    expect(p?.sellers[0].months).toEqual(flat(800));
    expect(sum12(p?.sellers[0].months) + (p?.kept[0].total ?? 0)).toBe(12000);
  });

  it("refuses when what is kept alone exceeds the shop figure", () => {
    const p = shopPreview(state(flat(100)), shop, [shop, ann, gone]);
    expect(p?.refusal).toContain("no longer sell here");
  });
});

const sum12 = (a: number[] | undefined): number => (a ?? []).reduce((s, x) => s + x, 0);

describe("break-even in the editor", () => {
  const shop = gridRow({ key: "s", kind: "shop", name: "Kensington", profit: series({ target: flat(1000) }), breakEven: [...Array<number>(11).fill(8333), 8337] });
  const bare = gridRow({ key: "b", kind: "shop" });

  it("loads the saved months, zeros when null or absent, as a copy", () => {
    const s = editorFor(shop, "profit", 2027);
    expect(s.breakEven).toEqual(shop.breakEven);
    expect(s.breakEven).not.toBe(shop.breakEven);
    expect(editorFor({ ...bare, breakEven: null }, "profit", 2027).breakEven).toEqual(zeros());
    expect(editorFor(agent, "profit", 2027).breakEven).toEqual(zeros());
  });

  it("splits the typed year evenly and the months add up to it", () => {
    const s = withBreakEvenAnnual(editorFor(bare, "profit", 2027), 100000);
    expect(s.breakEven).toEqual([...Array<number>(11).fill(8333), 8337]);
    expect(s.breakEven.reduce((a, b) => a + b, 0)).toBe(100000);
    expect(withBreakEvenAnnual(s, 0).breakEven).toEqual(zeros());
  });

  it("edits one month without touching the target months", () => {
    const s = editorFor(shop, "profit", 2027);
    const next = withBreakEvenMonth(s, 2, 9000);
    expect(next.breakEven[2]).toBe(9000);
    expect(s.breakEven[2]).toBe(8333);
    expect(next.months).toEqual(s.months);
  });

  it("is only for a shop on profit", () => {
    expect(hasBreakEven(shop, "profit")).toBe(true);
    expect(hasBreakEven(shop, "bookings")).toBe(false);
    expect(hasBreakEven(agent, "profit")).toBe(false);
  });

  it("makes the save input carry break-even for a shop only", () => {
    const withBe = buildSaveInput(withBreakEvenAnnual(editorFor(bare, "profit", 2027), 1200), bare);
    expect(withBe.ok && withBe.input.breakEven).toEqual(flat(100));
    const agentSave = buildSaveInput(editorFor(agent, "profit", 2027), agent);
    expect(agentSave.ok && agentSave.input).not.toHaveProperty("breakEven");
    const hw = gridRow({ key: "h", kind: "homeworker" });
    const hwSave = buildSaveInput(editorFor(hw, "profit", 2027), hw);
    expect(hwSave.ok && hwSave.input).not.toHaveProperty("breakEven");
  });

  it("writes the check line for every case", () => {
    const base = editorFor(shop, "profit", 2027);
    expect(breakEvenCheckText(withAnnual(base, 120000, undefined))).toBe("Break-even adds up to £100,000. Target is £20,000 above it.");
    expect(breakEvenCheckText(withAnnual(base, 80000, undefined))).toBe("Break-even adds up to £100,000. Target is £20,000 below it.");
    expect(breakEvenCheckText(withAnnual(base, 100000, undefined))).toBe("Break-even adds up to £100,000. Target is £0 above it.");
    expect(breakEvenCheckText(withAnnual(base, 0, undefined))).toBe("Break-even adds up to £100,000. No target set.");
    expect(breakEvenCheckText(withBreakEvenAnnual(base, 0))).toBe("No break-even set for this shop.");
  });
});

describe("break-even is sent only when changed", () => {
  const shop = gridRow({ key: "s", kind: "shop", profit: series({ target: flat(1000) }), breakEven: flat(500) });
  const noStretch = gridRow({ key: "n", kind: "shop", profit: series({ target: flat(1000), stretchPercent: null }), breakEven: flat(500) });

  it("omits it when untouched, even after a target edit", () => {
    const s = withAnnual(editorFor(shop, "profit", 2027), 24000, undefined);
    const r = buildSaveInput(s, shop);
    expect(r.ok && r.input).not.toHaveProperty("breakEven");
  });

  it("sends it when changed, then omits it again after the editor is re-seeded", () => {
    const edited = withBreakEvenMonth(editorFor(shop, "profit", 2027), 0, 600);
    const r = buildSaveInput(edited, shop);
    expect(r.ok && r.input.breakEven?.[0]).toBe(600);
    const again = buildSaveInput(markSaved(edited), shop);
    expect(again.ok && again.input).not.toHaveProperty("breakEven");
  });

  it("sends it again when changed back to the loaded value after a save of something else", () => {
    const s = markSaved(withBreakEvenMonth(editorFor(shop, "profit", 2027), 0, 600));
    const back = withBreakEvenMonth(s, 0, 500);
    const r = buildSaveInput(back, shop);
    expect(r.ok && r.input.breakEven?.[0]).toBe(500);
  });

  it("break-even-only change: months and stretch as loaded, break-even different", () => {
    const base = editorFor(shop, "profit", 2027);
    expect(isBreakEvenOnlyChange(base)).toBe(false);
    const be = withBreakEvenMonth(base, 1, 700);
    expect(isBreakEvenOnlyChange(be)).toBe(true);
    expect(isBreakEvenOnlyChange(withMonth(be, 0, 1))).toBe(false);
    expect(isBreakEvenOnlyChange({ ...be, stretch: 20 })).toBe(false);
    expect(isBreakEvenOnlyChange(markSaved(be))).toBe(false);
  });

  it("keeps sending the default stretch for a row with none stored, equal to the loaded one", () => {
    const be = withBreakEvenMonth(editorFor(noStretch, "profit", 2027), 1, 700);
    expect(be.stretchLoaded).toBe(10);
    expect(isBreakEvenOnlyChange(be)).toBe(true);
    const r = buildSaveInput(be, noStretch);
    expect(r.ok && r.input.stretchPercent).toBe(10);
    expect(r.ok && r.input.months).toEqual(flat(1000));
  });
});
