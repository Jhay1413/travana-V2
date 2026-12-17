import { BALANCE_ERRORS, BALANCE_LIMITS } from "@shared/balances/balances.contract";
import { addDays, daysBetween, formatDay, formatDayMonth } from "./dates";
import { pluralise } from "./text";

/** A balance can't be moved later than this many days before travel. */
export const LATEST_DAYS_BEFORE_TRAVEL = BALANCE_LIMITS.dueLatestDaysBeforeTravel;

/** The last day the due date can be moved to. */
export function latestAllowedDue(travelDate: string): string {
  return addDays(travelDate, -LATEST_DAYS_BEFORE_TRAVEL);
}

/** Too late to move when the latest allowed day is today or already gone. */
export function tooLateToMove(travelDate: string, today: string): boolean {
  return latestAllowedDue(travelDate) <= today;
}

export type QuickPickKey = "week1" | "week2" | "latest";

export interface QuickPick {
  key: QuickPickKey;
  /** "+ 1 week", with ": 22 Dec" added when the pick can be used. */
  label: string;
  date: string;
  /** Outside the window (after the latest allowed day, or not after today). */
  off: boolean;
}

/** + 1 week and + 2 weeks from the later of today and the current due date, then the latest allowed day. */
export function quickPicks(today: string, effectiveDue: string, latestAllowed: string): QuickPick[] {
  const base = effectiveDue > today ? effectiveDue : today;
  const defs: Array<{ key: QuickPickKey; text: string; date: string }> = [
    { key: "week1", text: "+ 1 week", date: addDays(base, 7) },
    { key: "week2", text: "+ 2 weeks", date: addDays(base, 14) },
    { key: "latest", text: "Latest allowed", date: latestAllowed },
  ];
  return defs.map((d) => {
    const off = d.date > latestAllowed || d.date <= today;
    return { key: d.key, date: d.date, off, label: off ? d.text : `${d.text}: ${formatDayMonth(d.date)}` };
  });
}

/** The line above the quick picks: the window, or why the date can't be moved any more. */
export function moveIntro(args: { dueDate: string; travelDate: string; today: string }): string {
  const { dueDate, travelDate, today } = args;
  const latest = latestAllowedDue(travelDate);
  const travel = formatDay(travelDate, today, true);
  if (latest <= today) {
    return `They travel ${travel}, so it’s too late to move the date: balances must be paid 2 weeks before travel. Take the payment or speak to a manager.`;
  }
  return `Balance due ${formatDay(dueDate, today, true)}. They travel ${travel}, so the latest you can move it to is ${formatDay(latest, today, true)}.`;
}

/** The small help under the date box. */
export function newDueHelp(newDue: string, travelDate: string, today: string): string {
  if (!newDue || newDue <= today) return "Pick a date after today";
  const gap = daysBetween(newDue, travelDate);
  return `${formatDay(newDue, today, true)}, ${pluralise(gap, "day")} before they travel`;
}

/** Why the picked date can't be saved (the design's wording), or null when it can. */
export function newDueProblem(args: { newDue: string; dueDate: string; travelDate: string; today: string }): string | null {
  const { newDue, dueDate, travelDate, today } = args;
  if (!newDue || newDue <= today) return BALANCE_ERRORS.dueAfterToday;
  if (newDue === dueDate) return BALANCE_ERRORS.dueSame;
  const latest = latestAllowedDue(travelDate);
  if (newDue > latest) return BALANCE_ERRORS.dueTooLate(formatDay(latest, today, true));
  return null;
}
