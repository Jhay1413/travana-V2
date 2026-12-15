import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { forwardsRepository } from "./forwards.repository";
import {
  addDaysYmd,
  addMonths,
  parseMonthKey,
  isInRollingOrLastYear,
  lastYearMonths,
  londonToday,
  paymentDate,
  rollingMonths,
  travelWindow,
} from "./forwards.dates";
import { buildForwardsCsv } from "./forwards.csv";
import { NO_ORGANISATION_CODE } from "../../utils/no-organisation";
import {
  FORWARD_LEAD_DAYS,
  type AgentTotalsRaw,
  type ForwardAgentRow,
  type ForwardBookingRaw,
  type ForwardBookingRow,
  type ForwardMonthBookingsResponse,
  type ForwardMonthRow,
  type ForwardOperatorRow,
  type ForwardsOverview,
  type ForwardUpcomingResponse,
  type MonthlyTotalsRaw,
  type OperatorCommissionRaw,
} from "./forwards.types";
import { activityLogService } from "../activity-log/activity-log.service";

export const DEFAULT_UPCOMING_DAYS = 14;

export { NO_ORGANISATION_CODE };

/**
 * The org every figure is scoped to. Fails closed: a platform admin with no organisation
 * selected must never fall through to a cross-org read.
 */
export function effectiveOrgId(scope: Scope): string {
  if (!scope.orgId) throw new AppError("Select an organisation first", 403, true, NO_ORGANISATION_CODE);
  return scope.orgId;
}

// Money is added in whole pence so every total reconciles exactly (no float drift).
const toPence = (n: number): number => Math.round(n * 100);
const fromPence = (p: number): number => p / 100;

const EMPTY: MonthlyTotalsRaw = {
  month: "", bookings: 0, sales: 0, commission: 0, commissionPaid: 0, bookingsUnpaid: 0, lastUnpaidTravelDate: null,
};

function indexByMonth(rows: MonthlyTotalsRaw[]): Map<string, MonthlyTotalsRaw> {
  return new Map(rows.map((r) => [r.month, r] as const));
}

/** Stable, distinct label: a missing name never collapses two operators into one "Unknown". */
function operatorLabel(r: OperatorCommissionRaw): string {
  if (r.id === null) return "Unknown operator";
  const name = r.name?.trim();
  return name ? name : `Operator ${r.id.slice(0, 8)}`;
}

/** Operator rows: booking commission on the booking's main operator, each upsell on its own operator (else its booking's). */
export function mergeOperatorRows(
  bookingRows: OperatorCommissionRaw[],
  upsellRows: OperatorCommissionRaw[],
): ForwardOperatorRow[] {
  const map = new Map<string, { id: string | null; name: string; pence: number }>();
  for (const r of [...bookingRows, ...upsellRows]) {
    const key = r.id ?? "__none__";
    const entry = map.get(key) ?? { id: r.id, name: operatorLabel(r), pence: 0 };
    entry.pence += toPence(r.commission);
    map.set(key, entry);
  }
  return Array.from(map.values())
    .map((e) => ({ id: e.id, name: e.name, commission: fromPence(e.pence) }))
    .sort((a, b) => b.commission - a.commission || a.name.localeCompare(b.name));
}

export function buildAgentRows(rows: AgentTotalsRaw[]): ForwardAgentRow[] {
  return rows
    .map((r): ForwardAgentRow => ({
      id: r.id,
      // transaction.user_id is NOT NULL, so a null id is unreachable today; kept as a defensive label.
      name: r.id === null ? "Unassigned" : (r.name ?? "Unknown user"),
      bookings: r.bookings,
      commission: fromPence(toPence(r.commission)),
    }))
    .sort((a, b) => b.commission - a.commission || a.name.localeCompare(b.name));
}

export function toBookingRow(r: ForwardBookingRaw): ForwardBookingRow {
  return {
    bookingId: r.bookingId,
    clientId: r.clientId,
    transactionId: r.transactionId,
    clientName: `${r.firstName} ${r.surename}`.trim(),
    title: r.title,
    destination: r.destination,
    travelDate: r.travelDate,
    paymentDate: paymentDate(r.travelDate),
    operatorName: r.operatorName,
    commission: fromPence(toPence(r.commission)),
    fullyPaid: r.fullyPaid,
  };
}

/**
 * Reconciliation (asserted in the service tests): sum(months.commission) = next12.commission
 * = sum(byOperator.commission) = sum(byAgent.commission), and commissionPaid + commissionUnpaid
 * = commission for every month. All come from the one included-bookings definition (forwards.sql.ts).
 */
export function buildOverview(
  months: string[],
  current: MonthlyTotalsRaw[],
  lastYear: MonthlyTotalsRaw[],
  targets: Map<string, number>,
  breakEvens: Map<string, number>,
  operatorBooking: OperatorCommissionRaw[],
  operatorUpsell: OperatorCommissionRaw[],
  agents: AgentTotalsRaw[],
): ForwardsOverview {
  const byMonth = indexByMonth(current);
  const byLastYear = indexByMonth(lastYear);
  const lastYearKeys = months.map((m) => addMonths(m, -12));

  const rows = months.map((month, i): ForwardMonthRow => {
    const r = byMonth.get(month) ?? EMPTY;
    const ly = byLastYear.get(lastYearKeys[i]);
    const commissionP = toPence(r.commission);
    const paidP = toPence(r.commissionPaid);
    return {
      month,
      ...travelWindow(month),
      bookings: r.bookings,
      sales: fromPence(toPence(r.sales)),
      commission: fromPence(commissionP),
      commissionPaid: fromPence(paidP),
      commissionUnpaid: fromPence(commissionP - paidP),
      bookingsUnpaid: r.bookingsUnpaid,
      lastYearCommission: ly && ly.bookings > 0 ? fromPence(toPence(ly.commission)) : null,
      target: targets.get(month) ?? null,
      breakEven: breakEvens.get(month) ?? null,
    };
  });

  const sumP = (pick: (r: ForwardMonthRow) => number) => rows.reduce((s, r) => s + toPence(pick(r)), 0);
  const commissionP = sumP((r) => r.commission);
  const paidP = sumP((r) => r.commissionPaid);
  const lastYearParts = rows.filter((r) => r.lastYearCommission !== null);

  const cur = rows[0];
  const curRaw = byMonth.get(cur.month) ?? EMPTY;
  const next = rows[1];

  let biggest: ForwardsOverview["biggestMonth"] = null;
  for (const r of rows) {
    if (r.commission > 0 && (biggest === null || r.commission > biggest.commission)) {
      biggest = { month: r.month, commission: r.commission };
    }
  }

  const unpaidDates = current.map((r) => r.lastUnpaidTravelDate).filter((d): d is string => d !== null);

  return {
    months: rows,
    currentMonth: {
      month: cur.month,
      commission: cur.commission,
      // In so far = paid tick, not the payment date.
      inSoFar: cur.commissionPaid,
      toCome: cur.commissionUnpaid,
      bookings: cur.bookings,
    },
    nextMonth: {
      month: next.month,
      commission: next.commission,
      bookings: next.bookings,
      lastYearCommission: next.lastYearCommission,
      travelFrom: next.travelFrom,
      travelTo: next.travelTo,
    },
    next12: {
      commission: fromPence(commissionP),
      lastYearCommission:
        lastYearParts.length === 0 ? null : fromPence(lastYearParts.reduce((s, r) => s + toPence(r.lastYearCommission ?? 0), 0)),
      bookings: rows.reduce((s, r) => s + r.bookings, 0),
    },
    biggestMonth: biggest,
    balances: {
      bookingsUnpaid: rows.reduce((s, r) => s + r.bookingsUnpaid, 0),
      commissionUnpaid: fromPence(commissionP - paidP),
      commissionPaid: fromPence(paidP),
      paidShare: commissionP > 0 ? paidP / commissionP : 0,
      lastUnpaidTravelDate: unpaidDates.length ? unpaidDates.reduce((a, b) => (a > b ? a : b)) : null,
    },
    byOperator: mergeOperatorRows(operatorBooking, operatorUpsell),
    byAgent: buildAgentRows(agents),
  };
}

/**
 * Company monthly target per rolling month (YYYY-MM -> amount), via the admin dashboard resolution.
 * Each calendar year is fetched once. A target <= 0 means not set, so it is left out (null).
 */
async function loadTargets(orgId: string, months: string[]): Promise<Map<string, number>> {
  const years = Array.from(new Set(months.map((m) => Number(m.slice(0, 4)))));
  const perYear = await Promise.all(years.map((y) => forwardsRepository.getOrgTargetsForYear(orgId, y)));
  const byYear = new Map(years.map((y, i) => [y, perYear[i]] as const));
  const out = new Map<string, number>();
  for (const m of months) {
    const p = parseMonthKey(m);
    const amount = p ? byYear.get(p.year)?.get(p.month) ?? 0 : 0;
    if (amount > 0) out.set(m, amount);
  }
  return out;
}

/** Sum of active shops' break-even per rolling month (YYYY-MM -> pounds); a total <= 0 means not set, so it is left out. */
async function loadBreakEvens(orgId: string, months: string[]): Promise<Map<string, number>> {
  const keys = months.flatMap((m) => {
    const p = parseMonthKey(m);
    return p ? [p.year * 100 + p.month] : [];
  });
  const out = new Map<string, number>();
  if (keys.length === 0) return out;
  const rows = await forwardsRepository.getShopBreakEvenTotals(orgId, Math.min(...keys), Math.max(...keys));
  const pence = new Map<string, number>();
  for (const r of rows) {
    const k = `${r.year}-${String(r.month).padStart(2, "0")}`;
    pence.set(k, (pence.get(k) ?? 0) + toPence(r.total));
  }
  for (const m of months) {
    const p = pence.get(m) ?? 0;
    if (p > 0) out.set(m, fromPence(p));
  }
  return out;
}

export const forwardsService = {
  async getOverview(scope: Scope, now: Date = new Date()): Promise<ForwardsOverview> {
    const orgId = effectiveOrgId(scope);
    const months = rollingMonths(now);
    const first = months[0];
    const last = months[months.length - 1];
    const lastYearFirst = lastYearMonths(now)[0];
    const current = { from: travelWindow(first).travelFrom, to: travelWindow(last).travelTo };
    // One grouped query covers last year's 12 months and the next 12 (they are contiguous).
    const wide = { from: travelWindow(lastYearFirst).travelFrom, to: current.to };

    const [totals, operatorBooking, operatorUpsell, agents, targets, breakEvens] = await Promise.all([
      forwardsRepository.getMonthlyTotals(orgId, wide.from, wide.to),
      forwardsRepository.getOperatorBookingCommission(orgId, current.from, current.to),
      forwardsRepository.getOperatorUpsellCommission(orgId, current.from, current.to),
      forwardsRepository.getAgentTotals(orgId, current.from, current.to),
      loadTargets(orgId, months),
      loadBreakEvens(orgId, months),
    ]);

    const monthSet = new Set(months);
    return buildOverview(
      months,
      totals.filter((t) => monthSet.has(t.month)),
      totals.filter((t) => !monthSet.has(t.month)),
      targets,
      breakEvens,
      operatorBooking,
      operatorUpsell,
      agents,
    );
  },

  async getUpcoming(scope: Scope, days: number = DEFAULT_UPCOMING_DAYS, now: Date = new Date()): Promise<ForwardUpcomingResponse> {
    const orgId = effectiveOrgId(scope);
    const from = londonToday(now);
    // N calendar dates starting today: today .. today + (days - 1).
    const to = addDaysYmd(from, days - 1);
    const raw = await forwardsRepository.listBookings(
      orgId,
      addDaysYmd(from, FORWARD_LEAD_DAYS),
      addDaysYmd(to, FORWARD_LEAD_DAYS),
    );
    const bookings = raw.map(toBookingRow);
    return {
      days,
      from,
      to,
      bookings,
      totals: {
        bookings: bookings.length,
        commission: fromPence(bookings.reduce((s, b) => s + toPence(b.commission), 0)),
        bookingsUnpaid: bookings.filter((b) => !b.fullyPaid).length,
      },
    };
  },

  async getMonthBookings(scope: Scope, month: string, now: Date = new Date()): Promise<ForwardMonthBookingsResponse> {
    const orgId = effectiveOrgId(scope);
    if (!isInRollingOrLastYear(month, now)) {
      throw new AppError("Month must be within the next 12 months or the same months last year", 400);
    }
    const window = travelWindow(month);
    const raw = await forwardsRepository.listBookings(orgId, window.travelFrom, window.travelTo);
    const bookings = raw.map((r) => ({ ...toBookingRow(r), agentName: r.agentName }));
    const commissionP = bookings.reduce((s, b) => s + toPence(b.commission), 0);
    const paidP = bookings.filter((b) => b.fullyPaid).reduce((s, b) => s + toPence(b.commission), 0);
    return {
      month,
      ...window,
      bookings,
      totals: {
        bookings: bookings.length,
        commission: fromPence(commissionP),
        commissionPaid: fromPence(paidP),
        commissionUnpaid: fromPence(commissionP - paidP),
        sales: fromPence(raw.reduce((s, r) => s + toPence(r.sales), 0)),
      },
    };
  },

  async exportCsv(scope: Scope, now: Date = new Date()): Promise<{ csv: string; filename: string }> {
    const overview = await forwardsService.getOverview(scope, now);
    activityLogService.recordEntity(scope, "export.csv", { type: "forwards" }, { summary: "Exported Forwards to CSV" });
    return { csv: buildForwardsCsv(overview), filename: `forwards-${londonToday(now)}.csv` };
  },
};
