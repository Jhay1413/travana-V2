import { perBooking } from "./organization-overview.math";
import type { TrendMonth } from "./organization-overview-windows";
import type {
  ActivityPeriod,
  AgentActivityCounts,
  AgentBookingCount,
  AgentPeriodTotals,
  HeadlineComparison,
  HeadlineResponse,
  HeadlineTotals,
  MonthlyProfitRow,
  PeriodFigures,
  ProfitTrendRow,
  TeamActivityResponse,
  TeamActivityRow,
  TeamSalesResponse,
  TeamSalesRow,
  WindowProfit,
} from "./organization-overview-team.types";
import type { TeamRosterEntry } from "./organization-overview.types";

function comparison(current: WindowProfit, previous: WindowProfit): HeadlineComparison {
  const nothing = previous.profit === 0 && previous.bookings === 0;
  return {
    profit: current.profit,
    bookings: current.bookings,
    previousProfit: nothing ? null : previous.profit,
    previousBookings: nothing ? null : previous.bookings,
  };
}

export function buildHeadline(totals: HeadlineTotals, workingDaysLeft: number): HeadlineResponse {
  const prev = totals.prevFullMonth;
  return {
    today: comparison(totals.today, totals.todayPrev),
    week: comparison(totals.week, totals.weekPrev),
    month: comparison(totals.month, totals.monthPrev),
    avgPerBooking: {
      value: perBooking(totals.month.profit, totals.month.bookings),
      previous: prev.bookings > 0 ? perBooking(prev.profit, prev.bookings) : null,
    },
    workingDaysLeft,
  };
}

const ZERO: PeriodFigures = { profit: 0, sales: 0, bookings: 0 };

function add(a: PeriodFigures, b: PeriodFigures): PeriodFigures {
  return { profit: a.profit + b.profit, sales: a.sales + b.sales, bookings: a.bookings + b.bookings };
}

export function shortfall(target: number, monthProfit: number): number {
  return target > 0 ? Math.max(0, target - monthProfit) : 0;
}

/**
 * Joins the roster (people set, targets, branches) with per-owner period totals.
 * Totals rows whose owner has no roster row (or no owner) fall into `unassigned`,
 * so rows + unassigned always equals the sum of every totals row (= the headline).
 */
export function buildTeamSales(roster: TeamRosterEntry[], totals: AgentPeriodTotals[]): TeamSalesResponse {
  const byAgent = new Map<string, AgentPeriodTotals>();
  for (const t of totals) if (t.agentId) byAgent.set(t.agentId, t);
  const listed = new Set(roster.map((r) => r.id));

  const rows = roster.map((r): TeamSalesRow => {
    const t = byAgent.get(r.id);
    const month = t?.month ?? ZERO;
    return {
      id: r.id,
      name: r.name,
      firstName: r.firstName,
      avatarUrl: r.avatarUrl,
      isHomeworker: r.isHomeworker,
      branches: r.branches.map((b) => ({ id: b.id, name: b.name })),
      today: t?.today ?? ZERO,
      week: t?.week ?? ZERO,
      month,
      avgPerBooking: perBooking(month.profit, month.bookings),
      target: r.target,
      toGo: shortfall(r.target, month.profit),
    };
  });

  // Best month profit first, then name (the roster itself carries no ordering).
  rows.sort((a, b) => b.month.profit - a.month.profit || a.name.localeCompare(b.name));

  let unassigned = { today: ZERO, week: ZERO, month: ZERO };
  for (const t of totals) {
    if (t.agentId && listed.has(t.agentId)) continue;
    unassigned = { today: add(unassigned.today, t.today), week: add(unassigned.week, t.week), month: add(unassigned.month, t.month) };
  }

  const sum = (pick: (r: TeamSalesRow) => PeriodFigures, extra: PeriodFigures) =>
    rows.reduce((acc, r) => add(acc, pick(r)), extra);
  const month = sum((r) => r.month, unassigned.month);
  return {
    rows,
    unassigned,
    totals: {
      today: sum((r) => r.today, unassigned.today),
      week: sum((r) => r.week, unassigned.week),
      month,
      avgPerBooking: perBooking(month.profit, month.bookings),
      target: rows.reduce((s, r) => s + r.target, 0),
      toGo: rows.reduce((s, r) => s + r.toGo, 0),
    },
  };
}

/** Fills every trend month (zeros when quiet) and attaches the target, null when none is set. */
export function buildProfitTrend(
  months: TrendMonth[],
  rows: MonthlyProfitRow[],
  targetsByYear: Map<number, Map<number, number>>,
): ProfitTrendRow[] {
  const byKey = new Map(rows.map((r) => [r.month, r] as const));
  return months.map((m) => {
    const row = byKey.get(m.key);
    const target = targetsByYear.get(m.year)?.get(m.month) ?? 0;
    return {
      month: m.key,
      profit: row?.commission ?? 0,
      bookings: row?.bookings ?? 0,
      target: target > 0 ? target : null,
    };
  });
}

/** Bookings / quotes sent as a ratio; 0 when no quotes were sent. */
export function conversionRatio(bookings: number, quotesSent: number): number {
  return quotesSent > 0 ? bookings / quotesSent : 0;
}

export function buildTeamActivity(
  period: ActivityPeriod,
  window: { from: Date; to: Date },
  roster: TeamRosterEntry[],
  counts: AgentActivityCounts[],
  bookingCounts: AgentBookingCount[],
): TeamActivityResponse {
  const countsBy = new Map(counts.map((c) => [c.agentId, c] as const));
  const bookingsBy = new Map<string, number>();
  for (const b of bookingCounts) if (b.agentId) bookingsBy.set(b.agentId, b.bookings);

  const rows = roster.map((r): TeamActivityRow => {
    const c = countsBy.get(r.id);
    const bookings = bookingsBy.get(r.id) ?? 0;
    const quotesSent = c?.quotesSent ?? 0;
    return {
      id: r.id,
      name: r.name,
      firstName: r.firstName,
      avatarUrl: r.avatarUrl,
      isHomeworker: r.isHomeworker,
      enquiries: c?.enquiries ?? 0,
      quotesSent,
      followUpsDone: c?.followUpsDone ?? 0,
      bookings,
      conversion: conversionRatio(bookings, quotesSent),
    };
  });
  // Most bookings first, then most quotes sent, then name.
  rows.sort((a, b) => b.bookings - a.bookings || b.quotesSent - a.quotesSent || a.name.localeCompare(b.name));
  const enquiries = rows.reduce((s, r) => s + r.enquiries, 0);
  const quotesSent = rows.reduce((s, r) => s + r.quotesSent, 0);
  const followUpsDone = rows.reduce((s, r) => s + r.followUpsDone, 0);
  const bookings = rows.reduce((s, r) => s + r.bookings, 0);
  return {
    period,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
    rows,
    totals: { enquiries, quotesSent, followUpsDone, bookings, conversion: conversionRatio(bookings, quotesSent) },
  };
}
