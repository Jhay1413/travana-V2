import { gbp, plural } from "@/lib/money";
import type { ForwardMonthRow } from "../types";
import { monthYear, windowLabel } from "./dates";

export type FactTone = "muted" | "green" | "gold" | "red";

export interface FactModel {
  key: "bookings" | "paid" | "unpaid" | "breakEven" | "target";
  label: string;
  value: string;
  /** Null when there is no sub line (the target fact then shows the "Set targets" link instead). */
  sub: string | null;
  tone: FactTone;
  /** True for the target and break-even facts when none is set. */
  setTargetsLink?: boolean;
}

export interface CheckpointModel {
  month: string;
  total: string;
  window: string;
  facts: FactModel[];
}

export function buildCheckpoint(m: ForwardMonthRow): CheckpointModel {
  const paidPct = m.commission > 0 ? Math.round((m.commissionPaid / m.commission) * 100) : 0;

  let target: FactModel;
  if (m.target === null) {
    target = { key: "target", label: "Target for month", value: "Not set", sub: null, tone: "muted", setTargetsLink: true };
  } else {
    const gap = m.commission - m.target;
    target =
      gap >= 0
        ? { key: "target", label: "Target for month", value: gbp(m.target), sub: `${gbp(gap)} above target`, tone: "green" }
        : { key: "target", label: "Target for month", value: gbp(m.target), sub: `${gbp(-gap)} short: target month`, tone: "red" };
  }

  let breakEven: FactModel;
  if (m.breakEven === null) {
    breakEven = { key: "breakEven", label: "Break-even for month", value: "Not set", sub: null, tone: "muted", setTargetsLink: true };
  } else {
    const gap = m.commission - m.breakEven;
    breakEven =
      gap >= 0
        ? { key: "breakEven", label: "Break-even for month", value: gbp(m.breakEven), sub: `${gbp(gap)} above break-even`, tone: "green" }
        : { key: "breakEven", label: "Break-even for month", value: gbp(m.breakEven), sub: `${gbp(-gap)} short: below break-even`, tone: "red" };
  }

  return {
    month: monthYear(m.month),
    total: gbp(m.commission),
    window: windowLabel(m.travelFrom, m.travelTo),
    facts: [
      {
        key: "bookings",
        label: "Bookings",
        value: String(m.bookings),
        sub: m.bookings > 0 ? `avg. ${gbp(m.commission / m.bookings)} each` : null,
        tone: "muted",
      },
      { key: "paid", label: "Commission, balance paid", value: gbp(m.commissionPaid), sub: `${paidPct}% of the month`, tone: "green" },
      {
        key: "unpaid",
        label: "Commission, balance not paid",
        value: gbp(m.commissionUnpaid),
        sub: `${plural(m.bookingsUnpaid, "booking")} not marked paid`,
        tone: "gold",
      },
      breakEven,
      target,
    ],
  };
}
