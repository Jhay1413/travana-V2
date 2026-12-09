import { gbp, plural } from "@/lib/money";
import type { ForwardBalances, ForwardMonthRow } from "../types";
import { monthName } from "./dates";

export const TARGETS_PATH = "/agency/targets";
export const SET_TARGETS_LABEL = "Set targets";
const LIST_LIMIT = 4;

/** Months that have a target and are still short of it. */
export function monthsBelowTarget(months: ForwardMonthRow[]): ForwardMonthRow[] {
  return months.filter((m) => m.target !== null && m.commission < m.target);
}

/** Months that have a break-even and are below it. */
export function monthsBelowBreakEven(months: ForwardMonthRow[]): ForwardMonthRow[] {
  return months.filter((m) => m.breakEven !== null && m.commission < m.breakEven);
}

/** "April, June and December"; more than four become "A, B, C, D and 2 more". */
export function monthListText(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= LIST_LIMIT) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const rest = names.length - LIST_LIMIT;
  return `${names.slice(0, LIST_LIMIT).join(", ")} and ${rest} more`;
}

export type TargetStepState = "below-break-even" | "below" | "none-below" | "no-targets";

export interface StepModel {
  key: "balances" | "targets" | "checkpoint";
  n: string;
  title: string;
  text: string;
  /** Shown after the text when set. */
  link?: { label: string; href: string };
}

export function targetStepState(months: ForwardMonthRow[]): TargetStepState {
  if (!months.some((m) => m.target !== null || m.breakEven !== null)) return "no-targets";
  if (monthsBelowBreakEven(months).length > 0) return "below-break-even";
  return monthsBelowTarget(months).length > 0 ? "below" : "none-below";
}

export const NO_BOOKINGS_TEXT = "No bookings in the next 12 months yet.";

export function buildSteps(months: ForwardMonthRow[], balances: ForwardBalances): StepModel[] {
  const hasBookings = months.some((m) => m.bookings > 0);
  const state = targetStepState(months);
  const below = monthsBelowTarget(months);

  const belowBreakEven = monthsBelowBreakEven(months);
  const names = (rows: ForwardMonthRow[]) => monthListText(rows.map((m) => monthName(m.month)));
  const verb = (n: number) => (n === 1 ? "is" : "are");
  const onlyBreakEven = !months.some((m) => m.target !== null);

  const targets: StepModel =
    state === "below-break-even"
      ? {
          key: "targets",
          n: "2",
          title: "Target months",
          // A month below break-even is listed there only; the target list holds the other months that are short of target.
          text: (() => {
            const rest = below.filter((m) => !belowBreakEven.includes(m));
            const first = `${names(belowBreakEven)} ${verb(belowBreakEven.length)} below break-even`;
            const sentence = rest.length > 0 ? `${first}; ${names(rest)} ${verb(rest.length)} below target.` : `${first}.`;
            return `${sentence} Highlighted in the chart below.`;
          })(),
        }
      : state === "below"
        ? {
          key: "targets",
          n: "2",
          title: "Target months",
          text: `${monthListText(below.map((m) => monthName(m.month)))} ${below.length === 1 ? "is" : "are"} below target. Highlighted in the chart below.`,
        }
      : state === "none-below"
        ? { key: "targets", n: "2", title: "Target months", text: onlyBreakEven
              ? "Every month with a break-even is above it."
              : months.some((m) => m.breakEven !== null)
                ? "Every month with a target is on or above it. Every month with a break-even is above it."
                : "Every month with a target is on or above it." }
        : {
            key: "targets",
            n: "2",
            title: "Target months",
            text: "No company targets or break-even are set for these months.",
            link: { label: SET_TARGETS_LABEL, href: TARGETS_PATH },
          };

  return [
    {
      key: "balances",
      n: "1",
      title: "Outstanding balances",
      text: !hasBookings
        ? NO_BOOKINGS_TEXT
        : balances.bookingsUnpaid > 0
          ? `${plural(balances.bookingsUnpaid, "booking")} not marked fully paid. ${gbp(balances.commissionUnpaid)} of commission depends on them.`
          : "Every booking in the next 12 months is marked fully paid.",
    },
    targets,
    {
      key: "checkpoint",
      n: "3",
      title: "Current checkpoint",
      text: !hasBookings ? NO_BOOKINGS_TEXT : `${Math.round(balances.paidShare * 100)}% of the next 12 months' commission is on bookings marked fully paid.`,
    },
  ];
}
