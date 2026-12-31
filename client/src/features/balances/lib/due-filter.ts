import { BALANCE_ERRORS } from "@shared/balances/balances.contract";
import type { BalanceFilter } from "../types";
import { formatDayMonth, monthName } from "./dates";

/** The due-date filter: what the controls show, and the range the list is actually asked for. */
export interface DueDates {
  /** "any", "custom" or a month "YYYY-MM". */
  choice: string;
  /** The From and To inputs as typed. */
  from: string;
  to: string;
  /** The applied range; unchanged while the inputs make no sense. */
  dueFrom: string | null;
  dueTo: string | null;
}

export const NO_DATES: DueDates = { choice: "any", from: "", to: "", dueFrom: null, dueTo: null };

/** How many months past the current one the picker offers. */
export const MONTHS_AHEAD = 24;

function utcKey(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}

/** The current month (of `today`, the London day) and the 24 after it. */
export function monthOptions(today: string): { value: string; label: string }[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: MONTHS_AHEAD + 1 }, (_, i) => {
    const first = utcKey(year, month + i, 1);
    return { value: first.slice(0, 7), label: `${monthName(first)} ${first.slice(0, 4)}` };
  });
}

/** First and last day of "YYYY-MM". */
export function monthRange(month: string): { from: string; to: string } {
  const year = Number(month.slice(0, 4));
  const next = Number(month.slice(5, 7));
  return { from: `${month}-01`, to: utcKey(year, next, 0) };
}

export function chooseDates(current: DueDates, choice: string): DueDates {
  if (choice === "any") return NO_DATES;
  // Custom starts from whatever is applied, so the list doesn't change until a date does.
  if (choice === "custom") return { ...current, choice, from: current.dueFrom ?? "", to: current.dueTo ?? "" };
  const { from, to } = monthRange(choice);
  return { choice, from, to, dueFrom: from, dueTo: to };
}

/** A date input gives years like 0002 while the year is still being typed: not a date yet. */
const complete = (value: string): string | null => (value >= "2000-01-01" ? value : null);

export function dueRangeError(dates: Pick<DueDates, "from" | "to">): string | null {
  const from = complete(dates.from);
  const to = complete(dates.to);
  return from && to && from > to ? BALANCE_ERRORS.dueRange : null;
}

export function editDates(current: DueDates, patch: { from?: string; to?: string }): DueDates {
  const next: DueDates = { ...current, ...patch };
  if (dueRangeError(next)) return next;
  return { ...next, dueFrom: complete(next.from), dueTo: complete(next.to) };
}

/** The chips that are themselves a window of due dates. */
export function isDateWindow(filter: BalanceFilter): boolean {
  return filter === "due" || filter === "overdue" || filter === "week" || filter === "month";
}

/** Picked dates on a date-window chip move to "All owing", so a month further ahead isn't silently empty. */
export function filterAfterDates(filter: BalanceFilter, dates: DueDates): BalanceFilter {
  return (dates.dueFrom || dates.dueTo) && isDateWindow(filter) ? "all" : filter;
}

const withYear = (key: string): string => `${formatDayMonth(key)} ${key.slice(0, 4)}`;

/** "due 1 Mar to 31 Mar 2027", "due from 1 Mar 2027", "due up to 31 Mar 2027", or "" with no dates applied. */
export function dueRangeLabel({ dueFrom, dueTo }: Pick<DueDates, "dueFrom" | "dueTo">): string {
  if (dueFrom && dueTo) {
    const sameYear = dueFrom.slice(0, 4) === dueTo.slice(0, 4);
    return `due ${sameYear ? formatDayMonth(dueFrom) : withYear(dueFrom)} to ${withYear(dueTo)}`;
  }
  if (dueFrom) return `due from ${withYear(dueFrom)}`;
  return dueTo ? `due up to ${withYear(dueTo)}` : "";
}
