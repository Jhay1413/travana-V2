/**
 * A shop's profit target is shared EQUALLY between the people who sell in it, in whole pounds. Anyone whose
 * figure for a month was set by hand keeps it; the rest of the shop figure is shared between the others
 * (leftover pounds go one each to the first of them in name order). One definition for the server (which
 * writes it) and the editor (which previews it before saving).
 */

export interface SplitSeller {
  userId: string;
  name: string;
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const pounds = (n: number): string => "£" + Math.round(n).toLocaleString("en-GB");

export const NO_SELLERS_MESSAGE = "Add someone who sells to this shop before setting its target.";

export type SplitRefusal = "over" | "all-hand";

/** The plain message naming the month and the amounts. */
export function refusalMessage(month: number, reason: SplitRefusal, typed: number, handTotal: number): string {
  const name = MONTH_NAMES[month - 1] ?? `Month ${month}`;
  return reason === "over"
    ? `${name}: the targets kept (set by hand, or for people who no longer sell here) add up to ${pounds(handTotal)}, which is more than the ${pounds(typed)} shop figure. Raise the shop figure to at least ${pounds(handTotal)}, or put those people back to automatic.`
    : `${name}: everyone who sells in this shop is set by hand (${pounds(handTotal)} together), so the shop figure has to be ${pounds(handTotal)}, not ${pounds(typed)}. Put someone back to automatic to share the difference.`;
}

export type MonthSplit =
  | { ok: true; amounts: Record<string, number>; auto: string[]; kept: string[] }
  | { ok: false; reason: SplitRefusal; handTotal: number };

const byName = (a: SplitSeller, b: SplitSeller): number =>
  a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" }) || a.userId.localeCompare(b.userId);

/**
 * One month. `hand` maps a seller's id to the figure they hold by hand (a hand-set 0 is still a hand-set figure).
 * `fixed` is what people who no longer sell here still hold in the shop: it stays, so the shop total always reconciles.
 */
export function splitMonth(total: number, sellers: readonly SplitSeller[], hand: Readonly<Record<string, number>>, fixed = 0): MonthSplit {
  const sorted = [...sellers].sort(byName);
  const kept = sorted.filter((s) => hand[s.userId] !== undefined);
  const auto = sorted.filter((s) => hand[s.userId] === undefined);
  const handTotal = kept.reduce((sum, s) => sum + (hand[s.userId] ?? 0), 0) + fixed;
  if (handTotal > total) return { ok: false, reason: "over", handTotal };
  if (auto.length === 0) return handTotal === total ? { ok: true, amounts: { ...hand }, auto: [], kept: kept.map((s) => s.userId) } : { ok: false, reason: "all-hand", handTotal };
  const rest = total - handTotal;
  const base = Math.floor(rest / auto.length);
  const extra = rest - base * auto.length;
  const amounts: Record<string, number> = {};
  for (const s of kept) amounts[s.userId] = hand[s.userId] ?? 0;
  auto.forEach((s, i) => {
    amounts[s.userId] = base + (i < extra ? 1 : 0);
  });
  return { ok: true, amounts, auto: auto.map((s) => s.userId), kept: kept.map((s) => s.userId) };
}

export type YearSplit =
  | { ok: true; perSeller: Record<string, number[]>; handMonths: Record<string, number[]> }
  | { ok: false; month: number; reason: SplitRefusal; handTotal: number; message: string };

/** The whole year: `handByMonth[i]` is month i+1's hand-set figures. Stops at the first month that cannot be split. */
export function splitYear(
  months: readonly number[],
  sellers: readonly SplitSeller[],
  handByMonth: ReadonlyArray<Readonly<Record<string, number>>>,
  fixedByMonth: readonly number[] = [],
): YearSplit {
  const perSeller: Record<string, number[]> = {};
  const handMonths: Record<string, number[]> = {};
  for (const s of sellers) {
    perSeller[s.userId] = [];
    handMonths[s.userId] = [];
  }
  for (let i = 0; i < 12; i++) {
    const total = months[i] ?? 0;
    const r = splitMonth(total, sellers, handByMonth[i] ?? {}, fixedByMonth[i] ?? 0);
    if (!r.ok) return { ok: false, month: i + 1, reason: r.reason, handTotal: r.handTotal, message: refusalMessage(i + 1, r.reason, total, r.handTotal) };
    for (const s of sellers) perSeller[s.userId].push(r.amounts[s.userId] ?? 0);
    for (const id of r.kept) handMonths[id].push(i + 1);
  }
  return { ok: true, perSeller, handMonths };
}
