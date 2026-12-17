import type {
  BalanceCandidate,
  CheckStamp,
  DepartureCheckKey,
  DepartureChecks,
  DepartureRawRow,
  DepartureRow,
  DepartureSummary,
  NotPaidByDeparture,
  StoredChecks,
} from "./departures.types";

const DAY_MS = 86_400_000;

export const FOUR_CHECKS = ["checkIn", "ticketsInHouse", "passportInfo", "ticketsPickUp"] as const;
type FourCheck = (typeof FOUR_CHECKS)[number];

const LABELS: Record<FourCheck, string> = {
  checkIn: "Check in",
  ticketsInHouse: "Tickets in house",
  passportInfo: "Passport info",
  ticketsPickUp: "Tickets pick up",
};

export function isFourCheck(key: DepartureCheckKey): key is FourCheck {
  return (FOUR_CHECKS as readonly string[]).includes(key);
}

/** Completed unlocks only when all four checks are ticked. */
export function canComplete(c: DepartureChecks): boolean {
  return FOUR_CHECKS.every((k) => c[k]);
}

/** The text stamped as "last change" for a tick or untick. */
export function stampWhat(key: DepartureCheckKey, value: boolean): string {
  if (key === "completed") return value ? "Completed" : "Reopened";
  if (key === "fullyPaid") return value ? "Fully paid" : "Marked not paid";
  return value ? LABELS[key] : `${LABELS[key]} unticked`;
}

/** The columns to write for a tick: the key itself, plus completed=false when a check is unticked. */
export function patchFor(key: DepartureCheckKey, value: boolean): Partial<DepartureChecks> {
  if (isFourCheck(key) && !value) return { [key]: false, completed: false };
  return { [key]: value };
}

function lastChangeOf(
  by: string | null,
  byName: string | null,
  at: Date | null,
  what: string | null,
): DepartureRow["lastChange"] {
  return at && what ? { by, byName, at: at.toISOString(), what } : null;
}

export function toDepartureRow(r: DepartureRawRow, todayYmd: string): DepartureRow {
  const clientName = `${r.firstName} ${r.surename}`.trim();
  return {
    bookingId: r.bookingId,
    transactionId: r.transactionId,
    clientId: r.clientId,
    clientName,
    leadPassenger: clientName,
    travelDate: r.travelDate,
    nights: r.nights,
    travellers: r.travellers,
    title: r.title,
    destination: r.destination,
    operatorName: r.operatorName,
    operatorLogoUrl: r.operatorLogoUrl,
    haysRef: r.haysRef,
    supplierRef: r.supplierRef,
    checks: {
      checkIn: r.checkIn ?? false,
      ticketsInHouse: r.ticketsInHouse ?? false,
      passportInfo: r.passportInfo ?? false,
      ticketsPickUp: r.ticketsPickUp ?? false,
      completed: r.completed ?? false,
      fullyPaid: r.fullyPaid ?? false,
    },
    lastChange: lastChangeOf(r.lastChangeBy, r.lastChangeByName, r.lastChangeAt, r.lastChangeWhat),
    finalBalanceDate: finalBalanceDate(r.travelDate, r.balanceDueWeeks),
    effectiveDue: r.effectiveDue,
    paidVia: r.paidVia === "payments" || r.paidVia === "tick" ? r.paidVia : null,
    owing: r.owing,
    dueNow: r.owing && isDueOn(r.travelDate, r.effectiveDue, todayYmd),
  };
}

/**
 * The row after a write: the stored checks and stamp replace the old ones. The paid flag is NOT taken from the stored
 * row (that is the old tick); it stays the derived value the row already had, and so does dueNow.
 */
export function withStored(row: DepartureRow, stored: StoredChecks): DepartureRow {
  const { lastChangeBy, lastChangeByName, lastChangeAt, lastChangeWhat, ...checks } = stored;
  return {
    ...row,
    checks: { ...checks, fullyPaid: row.checks.fullyPaid },
    lastChange: lastChangeOf(lastChangeBy, lastChangeByName, lastChangeAt, lastChangeWhat),
  };
}

export function stampFor(by: string | null, byName: string | null, at: Date, what: string): CheckStamp {
  return { by, byName, at, what };
}

/** Whole days from `todayYmd` to `ymd` (negative = past). Both are YYYY-MM-DD. */
export function daysUntil(todayYmd: string, ymd: string): number {
  return Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${todayYmd}T00:00:00Z`)) / DAY_MS);
}

/** Counts over rows already limited to [today, today + days], day N included. */
export function summarise(rows: DepartureRow[], todayYmd: string, days: number): DepartureSummary {
  const s: DepartureSummary = {
    days, upcoming: rows.length, notCompleted: 0, passportMissing: 0, leavingSoonNotCompleted: 0, notPaid: 0, notPaidSoon: 0,
    travellers: 0, missingBeforeTravel: 0, missingBreakdown: { notPaid: 0, ticketsNotIn: 0, passportMissing: 0 },
    balancesDueByDeparture: { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 },
  };
  for (const r of rows) {
    const left = daysUntil(todayYmd, r.travelDate);
    s.travellers += r.travellers;
    if (!r.checks.ticketsInHouse) s.missingBreakdown.ticketsNotIn++;
    if (!r.checks.completed) {
      s.notCompleted++;
      if (left <= 3) s.leavingSoonNotCompleted++;
    }
    if (!r.checks.passportInfo) {
      s.passportMissing++;
      s.missingBreakdown.passportMissing++;
    }
    if (r.dueNow) {
      s.notPaid++;
      s.missingBreakdown.notPaid++;
      if (left <= 7) s.notPaidSoon++;
    }
  }
  const b = s.missingBreakdown;
  s.missingBeforeTravel = b.notPaid + b.ticketsNotIn + b.passportMissing;
  return s;
}

/**
 * Buckets the travel dates (YYYY-MM-DD) of upcoming bookings that are not fully paid by whole London
 * days from today: 0-7, 8-14, then 15+ split by whether it is still the current calendar month.
 */
export function bucketNotPaid(travelDates: string[], todayYmd: string): NotPaidByDeparture {
  const out: NotPaidByDeparture = { within7Days: 0, days8to14: 0, laterThisMonth: 0, afterThisMonth: 0, total: 0 };
  const month = todayYmd.slice(0, 7);
  for (const ymd of travelDates) {
    const left = daysUntil(todayYmd, ymd);
    if (left < 0) continue;
    out.total++;
    if (left <= 7) out.within7Days++;
    else if (left <= 14) out.days8to14++;
    else if (ymd.slice(0, 7) === month) out.laterThisMonth++;
    else out.afterThisMonth++;
  }
  return out;
}

/** Used when a booking has no main operator, or the operator has no org_tour_operator row. */
export const DEFAULT_BALANCE_DUE_WEEKS = 14;

/** Final-balance date (YYYY-MM-DD): travel date minus the operator's weeks; a null weeks value falls back to 14. */
export function finalBalanceDate(travelDate: string, weeks: number | null): string {
  const w = weeks ?? DEFAULT_BALANCE_DUE_WEEKS;
  return new Date(Date.parse(`${travelDate}T00:00:00Z`) - w * 7 * DAY_MS).toISOString().slice(0, 10);
}

/**
 * THE balance-due rule (one source of truth for the dashboard card, the alert tiles and the list page), before the
 * paid tick: not departed (travel date today or later) and today on or after the final-balance date. The boundary
 * day itself is due. Callers add "not ticked fully paid".
 */
export function isBalanceDue(travelDate: string, weeks: number | null, todayYmd: string): boolean {
  return travelDate >= todayYmd && todayYmd >= finalBalanceDate(travelDate, weeks);
}

/**
 * The balance-due rule against the due date in force (a moved date, else the operator-weeks date): not departed and
 * today on or after `dueYmd`. The boundary day itself is due. Callers add "not paid in full".
 */
export function isDueOn(travelDate: string, dueYmd: string, todayYmd: string): boolean {
  return travelDate >= todayYmd && todayYmd >= dueYmd;
}

/** Travel dates of the not-paid-in-full candidates that are balance due. */
export function balancesDueDates(candidates: BalanceCandidate[], todayYmd: string): string[] {
  return candidates.filter((c) => isDueOn(c.travelDate, c.effectiveDue, todayYmd)).map((c) => c.travelDate);
}
