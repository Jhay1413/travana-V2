import type { GridRow, SaveGridRowInput, TargetMetric } from "../types";
import { bookingsForProfit } from "@shared/targets-bookings";
import { NO_SELLERS_MESSAGE, splitYear } from "@shared/targets-split";
import { METRIC_LABEL, full, money, sum } from "./grid-format";
import { noAverageText, targetOf } from "./grid-model";
import { parseBonus } from "./parse";
import { evenSplit, lastYearShape, splitTotal, type SplitMode } from "./splits";

export const DEFAULT_STRETCH = 10;
export const MAX_STRETCH = 200;
/** "Last year +10%" scales the total by this. */
export const LAST_YEAR_UPLIFT = 1.1;

/** Only profit is typed; the bookings target is worked out from it. */
export type EditorMetric = "profit";

export interface EditorState {
  key: string;
  metric: EditorMetric;
  year: number;
  split: SplitMode;
  stretch: number;
  bonus1: string;
  bonus2: string;
  /** Homeworker profit only: why an admin changed the figure. */
  note: string;
  /** The note as loaded; the save sends `note` only when the box differs from it. */
  noteLoaded: string;
  months: number[];
  /** Shop rows, profit only: the break-even months (twelve, zeros when not set). */
  breakEven: number[];
  /** The break-even, target months and stretch as loaded (or last saved): a save sends break-even only when it differs from these. */
  breakEvenLoaded: number[];
  monthsLoaded: number[];
  stretchLoaded: number;
}

export const MAX_NOTE = 500;

/** Homeworker rows on the profit type carry the override note, own figure and undo. */
export const hasOverrideTools = (row: GridRow, metric: TargetMetric): boolean => row.kind === "homeworker" && metric === "profit";

/** Undo is offered only while an override differs from an own figure that exists to go back to. */
export function canUndoOverride(row: GridRow, metric: TargetMetric): boolean {
  const o = hasOverrideTools(row, metric) ? row.profit.override : undefined;
  return !!o && o.isOverridden && o.selfTotal !== null;
}

/** "Their own target: £X" for a homeworker's profit row when they have set one. */
export function ownFigureText(row: GridRow, metric: TargetMetric): string | null {
  const o = hasOverrideTools(row, metric) ? row.profit.override : undefined;
  return o && o.selfTotal !== null ? `Their own target: ${full(o.selfTotal, "profit")}` : null;
}

const bonusText = (n: number | null | undefined): string => (n === null || n === undefined ? "" : String(n));

/** Loads a row's saved values for one measure and year (Reset and "who / type changed" both come through here). */
export function editorFor(row: GridRow, metric: EditorMetric, year: number): EditorState {
  const saved = targetOf(row, metric);
  const loadedNote = hasOverrideTools(row, metric) ? (row.profit.override?.note ?? "") : "";
  return {
    key: row.key,
    metric,
    year,
    split: "seasonal",
    stretch: row[metric].stretchPercent ?? DEFAULT_STRETCH,
    bonus1: bonusText(row.bonus?.atTarget),
    bonus2: bonusText(row.bonus?.atStretch),
    note: loadedNote,
    noteLoaded: loadedNote,
    months: saved ? saved.slice() : Array<number>(12).fill(0),
    breakEven: row.breakEven ? row.breakEven.slice() : Array<number>(12).fill(0),
    breakEvenLoaded: row.breakEven ? row.breakEven.slice() : Array<number>(12).fill(0),
    monthsLoaded: saved ? saved.slice() : Array<number>(12).fill(0),
    stretchLoaded: row[metric].stretchPercent ?? DEFAULT_STRETCH,
  };
}

/** What the editor shows before anything is clicked: the first agent (else the first row), profit. */
export function initialRow(rows: readonly GridRow[]): GridRow | undefined {
  return rows.find((r) => r.kind === "agent") ?? rows[0];
}

export const total = (s: EditorState): number => sum(s.months);

export function withAnnual(s: EditorState, annual: number, previous: GridRow | undefined): EditorState {
  // Always shaped from last year (never from the months as they stand), so typing digit by digit matches pasting.
  const base = s.split === "last" ? lastYearShape(previous, s.metric) : null;
  return { ...s, months: splitTotal(annual, s.split, base) };
}

export function withSplit(s: EditorState, mode: SplitMode, previous: GridRow | undefined): EditorState {
  const current = total(s);
  if (mode === "last") {
    return { ...s, split: mode, months: splitTotal(Math.round(current * LAST_YEAR_UPLIFT), mode, lastYearShape(previous, s.metric)) };
  }
  return { ...s, split: mode, months: splitTotal(current, mode, null) };
}

export function withMonth(s: EditorState, index: number, value: number): EditorState {
  const months = s.months.slice();
  months[index] = value;
  return { ...s, months };
}

const sameNumbers = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export const breakEvenChanged = (s: EditorState): boolean => !sameNumbers(s.breakEven, s.breakEvenLoaded);

/** True when only the break-even was edited: the target months and stretch are as loaded. Save then works even if the share preview refuses. */
export const isBreakEvenOnlyChange = (s: EditorState): boolean =>
  breakEvenChanged(s) && sameNumbers(s.months, s.monthsLoaded) && s.stretch === s.stretchLoaded;

/** After a successful save the saved values become the loaded ones, so a second save sends no break-even. */
export const markSaved = (s: EditorState): EditorState => ({
  ...s,
  breakEvenLoaded: s.breakEven.slice(),
  monthsLoaded: s.months.slice(),
  stretchLoaded: s.stretch,
});

export const breakEvenTotal = (s: EditorState): number => sum(s.breakEven);

/** The break-even block is for a shop on the profit measure only. */
export const hasBreakEven = (row: GridRow, metric: TargetMetric): boolean => row.kind === "shop" && metric === "profit";

/** Typing the year break-even splits it evenly across the months (remainder in December), like the target annual box. */
export function withBreakEvenAnnual(s: EditorState, annual: number): EditorState {
  return { ...s, breakEven: evenSplit(annual) };
}

export function withBreakEvenMonth(s: EditorState, index: number, value: number): EditorState {
  const breakEven = s.breakEven.slice();
  breakEven[index] = value;
  return { ...s, breakEven };
}

/** Sentence under the break-even months. Information only: a target below the break-even never blocks Save. */
export function breakEvenCheckText(s: EditorState): string {
  const be = breakEvenTotal(s);
  if (!(be > 0)) return "No break-even set for this shop.";
  const target = total(s);
  const head = `Break-even adds up to ${money(be)}.`;
  if (!(target > 0)) return `${head} No target set.`;
  return target >= be ? `${head} Target is ${money(target - be)} above it.` : `${head} Target is ${money(be - target)} below it.`;
}

/** Sentence under the months: the total and the stretch figure. */
export function checkText(s: EditorState): string {
  const sumMonths = total(s);
  let text = `Months add up to ${full(sumMonths, s.metric)}.`;
  if (s.stretch) text += ` Stretch target: ${full(sumMonths * (1 + s.stretch / 100), s.metric)}.`;
  // A shop's figure is shared out between its sellers: the preview below the months says how, so no sentence about agents here.
  return text;
}

export const TYPE_BADGE: Record<GridRow["kind"], { label: string; bg: string; fg: string }> = {
  shop: { label: "Shop", bg: "#DBEAFE", fg: "#1D4ED8" },
  agent: { label: "Shop agent", bg: "#F1F4F8", fg: "#1F2D44" },
  homeworker: { label: "Homeworker", bg: "#FEF3C7", fg: "#92400E" },
};

export const editorHead = (row: GridRow, s: EditorState): string => `${row.name} · ${METRIC_LABEL[s.metric].toLowerCase()} · ${s.year}`;

/**
 * The shop's targets for the editor's year: the saved profit target and the bookings target worked out from it
 * ("Profit: £66,000", "Bookings: 440", "Bookings: no bookings target yet" or "not set").
 */
export function shopTargetChips(row: GridRow): Array<{ metric: TargetMetric | "breakEven"; label: string; set: boolean }> {
  const profit = targetOf(row, "profit");
  const bookings = targetOf(row, "bookings");
  const average = row.bookings.average;
  const breakEvenSet = sum(row.breakEven ?? []) > 0;
  const bookingsText = bookings
    ? full(row.bookings.yearTarget ?? sum(bookings), "bookings")
    : average && average.profitPerBooking === null
      ? "no bookings target yet"
      : "not set";
  return [
    { metric: "profit", set: !!profit, label: `Profit: ${profit ? full(sum(profit), "profit") : "not set"}` },
    { metric: "bookings", set: !!bookings, label: `Bookings: ${bookingsText}` },
    { metric: "breakEven", set: breakEvenSet, label: `Break-even: ${breakEvenSet ? money(sum(row.breakEven ?? [])) : "not set"}` },
  ];
}

/**
 * The read-only line under the year target: the bookings target for the months being edited, worked out live from
 * the row's own average profit per booking, or why there is none yet.
 */
export function bookingsInfo(s: EditorState, row: GridRow): string {
  const average = row.bookings.average;
  if (!average) return "";
  if (average.profitPerBooking === null) return noAverageText(average);
  const profit = total(s);
  if (!(profit > 0)) return "Bookings target: enter a profit target to see it.";
  return `Bookings target: ${bookingsForProfit(profit, average.profitPerBooking)} — ${money(profit)} ÷ ${money(average.profitPerBooking)} average profit per booking (last 12 months)`;
}

export interface PreviewSeller {
  userId: string;
  name: string;
  /** Twelve whole pounds. */
  months: number[];
  /** Months (1 to 12) this person keeps by hand. */
  handMonths: number[];
  total: number;
}

/** Someone who no longer sells here but still holds a target in the shop: it stays, so the numbers reconcile. */
export interface PreviewKept {
  userId: string;
  name: string;
  total: number;
}

export interface ShopPreview {
  sellers: PreviewSeller[];
  /** People who no longer sell here and still hold a target (kept). */
  kept: PreviewKept[];
  /** The plain reason the save would be refused (also what the server says), or null. */
  refusal: string | null;
}

/** "Ann £4,000 (set by hand, kept)" / "Bob £2,000": what each seller holds for the year after this save. */
export function previewLine(p: PreviewSeller): string {
  return `${p.name} ${full(p.total, "profit")}${p.handMonths.length > 0 ? " (set by hand, kept)" : ""}`;
}

export const previewKeptLine = (k: PreviewKept): string => `${k.name} ${full(k.total, "profit")} (no longer sells here, kept)`;

/**
 * What saving a shop figure would do: the same equal split the server makes, with hand-set months kept. Null for rows
 * that are not shops. `refusal` is set (and Save must be disabled) when it would be refused.
 */
export function shopPreview(s: EditorState, row: GridRow, rows: readonly GridRow[]): ShopPreview | null {
  if (row.kind !== "shop") return null;
  const sellers = row.sellers ?? [];
  const sellerIds = new Set(sellers.map((x) => x.userId));
  // Agent rows of the shop whose person is not a seller (any more) but who hold a target: kept as they are.
  const keptRows = rows.filter((r) => r.kind === "agent" && r.branchId === row.branchId && r.userId !== null && !sellerIds.has(r.userId) && sum(r.profit.target ?? []) > 0);
  const kept = keptRows.map((r) => ({ userId: r.userId ?? "", name: r.name, total: sum(r.profit.target ?? []) }));
  const fixed = Array.from({ length: 12 }, (_, i) => sum(keptRows.map((r) => r.profit.target?.[i] ?? 0)));
  if (sellers.length === 0) return { sellers: [], kept, refusal: NO_SELLERS_MESSAGE };
  const hand = Array.from({ length: 12 }, (_, i) => {
    const month: Record<string, number> = {};
    for (const sel of sellers) {
      const agent = rows.find((r) => r.kind === "agent" && r.branchId === row.branchId && r.userId === sel.userId);
      if (agent?.profit.handSetMonths?.includes(i + 1)) month[sel.userId] = agent.profit.target?.[i] ?? 0;
    }
    return month;
  });
  const split = splitYear(s.months.map((m) => Math.max(0, Math.round(m))), sellers, hand, fixed);
  if (!split.ok) return { sellers: [], kept, refusal: split.message };
  return {
    kept,
    sellers: sellers.map((sel) => ({ userId: sel.userId, name: sel.name, months: split.perSeller[sel.userId], handMonths: split.handMonths[sel.userId], total: sum(split.perSeller[sel.userId]) })),
    refusal: null,
  };
}

/** Agent rows: a "Set by hand" marker (and "Back to automatic") applies while any month is set by hand. */
export const hasHandSetMonths = (row: GridRow): boolean => row.kind === "agent" && (row.profit.handSetMonths?.length ?? 0) > 0;

export type SaveBuild = { ok: true; input: SaveGridRowInput } | { ok: false; message: string };

/** Checks what was typed and builds the save request. */
export function buildSaveInput(s: EditorState, row: GridRow): SaveBuild {
  if (s.stretch < 0 || s.stretch > MAX_STRETCH) return { ok: false, message: `Stretch must be between 0 and ${MAX_STRETCH}.` };
  const input: SaveGridRowInput = {
    year: s.year,
    metric: s.metric,
    kind: row.kind,
    branchId: row.branchId,
    months: s.months.map((m) => Math.max(0, Math.round(m))),
    stretchPercent: Math.round(s.stretch),
  };
  if (row.kind !== "shop" && row.userId) input.userId = row.userId;
  // Only a changed break-even is sent, so a target save never overwrites a figure another admin saved meanwhile.
  if (hasBreakEven(row, s.metric) && breakEvenChanged(s)) input.breakEven = s.breakEven.map((m) => Math.max(0, Math.round(m)));
  if (hasOverrideTools(row, s.metric)) {
    const note = s.note.trim();
    if (note.length > MAX_NOTE) return { ok: false, message: `The note must be ${MAX_NOTE} characters or fewer.` };
    // Only a changed note is sent, so a save never rewrites notes it was not asked to change.
    if (note !== s.noteLoaded.trim()) input.note = note;
  }
  if (row.kind === "homeworker") {
    const at = parseBonus(s.bonus1);
    const st = parseBonus(s.bonus2);
    if (!at.ok || !st.ok) return { ok: false, message: "Bonus must be a number from 0 to 100, with up to two decimals." };
    input.bonusAtTarget = at.value;
    input.bonusAtStretch = st.value;
  }
  return { ok: true, input };
}

/** The editor to show: the one being edited while its row still exists, otherwise the default one. */
export function resolveEditor(current: EditorState | null, rowsFor: (year: number) => readonly GridRow[], fallback: EditorState | null): EditorState | null {
  return current && rowsFor(current.year).some((r) => r.key === current.key) ? current : fallback;
}
