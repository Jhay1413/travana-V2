/**
 * Read side of the Monthly usage page. Figures are estimates for display: nothing here caps or bills.
 * Months and days are London calendar ones, except the older monthly counters used before event tracking began
 * (sendseven_message_usage and sms_credit_usage), which are keyed by UTC month.
 */
import {
  USAGE_METRICS,
  USAGE_METRIC_LABELS,
  USAGE_MONTHS_BACK,
  usageTypeLabel,
  type PlanFitView,
  type UsageAgentRow,
  type UsageAlertSettings,
  type UsageAlertSettingsView,
  type UsageDay,
  type UsageHistoryCell,
  type UsageHistoryMonth,
  type UsageHistoryView,
  type UsageMetric,
  type UsageMonthView,
  type UsageStatus,
} from "@shared/usage/usage.contract";
import type { PlanExtraPrices } from "@shared/billing/plan.contract";
import type { Plan } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { londonMidnight, toUkWallClock } from "../../utils/uk-time";
import { ukDateString } from "../../utils/london-dates";
import { planService } from "../plan/plan.service";
import { platformAdminCreditsRepository } from "../platform-admin/platform-admin-credits.repository";
import { usageRepository } from "./usage.repository";
import { resolveAllowance, type AgencyAllowanceFigures } from "./usage-allowance.service";
import { usageEventRepository, type UsageRange } from "./usage-event.repository";
import { usageAlertSettingsRepository } from "./usage-alert-settings.repository";
import type { UsageAgentTotal, UsageDayTotal, UsageTypeTotal } from "./usage.types";

const AVERAGE_MONTHS = 6;

const GO_LIVE_CACHE_MS = 5 * 60 * 1000;

// Legacy rows are read newest first; this covers the longest history asked for (12 months) plus the current one
// and any row dated ahead of the London month.
const LEGACY_ROWS = 14;

const PRICE_KEYS: Record<UsageMetric, keyof PlanExtraPrices> = {
  whatsapp: "whatsappPence",
  sms: "smsPence",
  social: "socialPence",
  scrape: "scrapePence",
};

/** One metric's figure for the current London month. */
export interface CurrentMetricUsage {
  used: number;
  allowance: number | null;
  pricePence: number | null;
}

/** The current London month's figures, shared by the Billing usage panel and the alert emails. */
export interface CurrentUsage {
  /** YYYY-MM */
  month: string;
  day: number;
  daysInMonth: number;
  metrics: Record<UsageMetric, CurrentMetricUsage>;
}

/** Estimated price of the units over the allowance (nothing is billed); null when there is no figure, allowance or price. */
export function extraPence(used: number | null, allowance: number | null, pricePence: number | null): number | null {
  if (used === null || allowance === null || pricePence === null) return null;
  return Math.max(0, used - allowance) * pricePence;
}

export function projectUsage(used: number, todayDay: number, daysInMonth: number): number {
  return Math.round((used / todayDay) * daysInMonth);
}

export function usageStatus(used: number | null, allowance: number | null, projection: number | null): UsageStatus {
  if (used === null || allowance === null) return "on_track";
  if (used > allowance) return "over";
  return projection !== null && projection > allowance ? "will_go_over" : "on_track";
}

const monthKey = (year: number, month: number): string => {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

function shiftMonth(key: string, by: number): string {
  const [year, month] = key.split("-").map(Number);
  return monthKey(year!, month! + by);
}

function daysIn(key: string): number {
  const [year, month] = key.split("-").map(Number);
  return new Date(Date.UTC(year!, month!, 0)).getUTCDate();
}

/** The London months `first`..`last` as UTC instants. */
function monthRange(first: string, last: string): UsageRange {
  return { from: londonMidnight(`${first}-01`), to: londonMidnight(`${shiftMonth(last, 1)}-01`) };
}

interface Today {
  month: string;
  day: number;
}

function londonToday(now: Date): Today {
  const w = toUkWallClock(now);
  return { month: monthKey(w.year, w.month), day: w.day };
}

interface OrgContext {
  plan: Plan;
  whatsappLimit: number | null;
  smsLimit: number | null;
  whatsappUnlimited: boolean;
  smsUnlimited: boolean;
  /** Keyed by YYYY-MM. */
  sms: Map<string, { used: number; granted: number }>;
  whatsappLegacy: Map<string, number>;
  firstEventAt: Date | null;
  /** YYYY-MM (London) of the first usage recorded by any agency; null when nothing has been. */
  goLiveMonth: string | null;
}

// Only a go-live month that is already past is kept: during the first month (or before it) the answer is re-read, so
// a server never holds on to a month later than the real one.
let goLiveCache: { month: string; readAt: number } | null = null;

export function resetGoLiveCache(): void {
  goLiveCache = null;
}

async function goLiveMonth(): Promise<string | null> {
  if (goLiveCache && Date.now() - goLiveCache.readAt < GO_LIVE_CACHE_MS) return goLiveCache.month;
  const earliest = await usageEventRepository.earliestEventAt();
  if (!earliest) return null;
  const month = ukDateString(earliest).slice(0, 7);
  if (month < ukDateString(new Date()).slice(0, 7)) goLiveCache = { month, readAt: Date.now() };
  return month;
}

async function loadContext(orgId: string): Promise<OrgContext> {
  if (!orgId) throw new AppError("No organisation in scope", 403);
  const [plan, limits, smsConfig, smsRows, history, firstEventAt, liveFrom] = await Promise.all([
    planService.getOrgPlan(orgId),
    usageRepository.getLimits(orgId),
    platformAdminCreditsRepository.findOrgCreditConfig(orgId),
    platformAdminCreditsRepository.findUsageByOrg(orgId, LEGACY_ROWS),
    usageRepository.getOrgHistory(orgId, LEGACY_ROWS),
    usageEventRepository.firstEventAt(orgId),
    goLiveMonth(),
  ]);
  return {
    plan,
    whatsappLimit: limits?.monthlySendsevenMsgLimit ?? null,
    smsLimit: smsConfig?.monthlySmsCreditLimit ?? null,
    whatsappUnlimited: limits?.whatsappUnlimited ?? false,
    smsUnlimited: limits?.smsUnlimited ?? false,
    sms: new Map(smsRows.map((r) => [r.periodStart.slice(0, 7), { used: r.creditsUsed, granted: r.creditsGranted }])),
    whatsappLegacy: new Map(history.sendseven.map((r) => [r.periodStart.slice(0, 7), r.sentCount])),
    firstEventAt,
    goLiveMonth: liveFrom,
  };
}

const agencyFigures = (ctx: OrgContext, month: string): AgencyAllowanceFigures => ({
  whatsappLimit: ctx.whatsappLimit,
  smsLimit: ctx.smsLimit,
  smsGranted: ctx.sms.get(month)?.granted ?? 0,
  whatsappUnlimited: ctx.whatsappUnlimited,
  smsUnlimited: ctx.smsUnlimited,
});

const priceOf = (plan: { extraPrices: PlanExtraPrices | null }, metric: UsageMetric): number | null =>
  plan.extraPrices?.[PRICE_KEYS[metric]] ?? null;

/**
 * From the month tracking began (the same for every agency) figures come from events only, so an agency with none
 * shows 0; earlier months use the older monthly counters.
 */
const usesEvents = (ctx: OrgContext, month: string): boolean => ctx.goLiveMonth !== null && month >= ctx.goLiveMonth;

/** The month's figure when it does not come from events. Social and scrapes had no counter before tracking. */
function legacyUsed(ctx: OrgContext, month: string, metric: UsageMetric, today: Today): number | null {
  if (metric === "whatsapp") return ctx.whatsappLegacy.get(month) ?? 0;
  if (metric === "sms") return ctx.sms.get(month)?.used ?? 0;
  return month === today.month ? 0 : null;
}

/** Used figures per metric for each of the months. */
async function totalsFor(orgId: string, ctx: OrgContext, months: string[], today: Today): Promise<Map<string, Record<UsageMetric, number | null>>> {
  const tracked = months.filter((m) => usesEvents(ctx, m)).sort();
  const events = tracked.length
    ? await usageEventRepository.monthlyTotals(orgId, monthRange(tracked[0]!, tracked[tracked.length - 1]!))
    : [];
  return new Map(
    months.map((month) => {
      const fromEvents = usesEvents(ctx, month);
      const used = {} as Record<UsageMetric, number | null>;
      for (const metric of USAGE_METRICS) {
        used[metric] = fromEvents
          ? (events.find((r) => r.month === month && r.metric === metric)?.count ?? 0)
          : legacyUsed(ctx, month, metric, today);
      }
      return [month, used];
    }),
  );
}

/** Whether a month has any figure of its own: recorded events, or a row in an older monthly counter. */
const hasFigures = (ctx: OrgContext, month: string): boolean =>
  usesEvents(ctx, month) || ctx.whatsappLegacy.has(month) || ctx.sms.has(month);

function historyMonth(ctx: OrgContext, month: string, used: Record<UsageMetric, number | null>): UsageHistoryMonth {
  const metrics = {} as Record<UsageMetric, UsageHistoryCell>;
  let extra = 0;
  for (const metric of USAGE_METRICS) {
    const { allowance } = resolveAllowance(metric, agencyFigures(ctx, month), ctx.plan.allowances ?? {});
    const figure = used[metric];
    metrics[metric] = { used: figure, allowance, over: figure !== null && allowance !== null && figure > allowance };
    extra += extraPence(figure, allowance, priceOf(ctx.plan, metric)) ?? 0;
  }
  return { month, metrics, extraPence: extra };
}

const previousMonths = (current: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => shiftMonth(current, -(i + 1)));

function dailyRows(month: string, metric: UsageMetric, rows: UsageDayTotal[]): UsageDay[] {
  let running = 0;
  return Array.from({ length: daysIn(month) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, "0")}`;
    const count = rows.find((r) => r.date === date && r.metric === metric)?.count ?? 0;
    running += count;
    return { date, day: i + 1, count, total: running };
  });
}

function typeRows(metric: UsageMetric, rows: UsageTypeTotal[]) {
  return rows
    .filter((r) => r.metric === metric)
    .map((r) => ({ type: r.type, label: usageTypeLabel(r.type), count: r.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** One row per person, plus "AI assistant" for AI sends and "Automatic" for anything else with no person. */
function agentRows(metric: UsageMetric, rows: UsageAgentTotal[]): UsageAgentRow[] {
  const byKey = new Map<string, UsageAgentRow>();
  for (const r of rows) {
    if (r.metric !== metric) continue;
    const isAi = r.source === "ai";
    const userId = isAi ? null : r.userId;
    const key = isAi ? "ai" : userId ? `user:${userId}` : "auto";
    const name = isAi ? "AI assistant" : userId ? (r.userName ?? "Unknown") : "Automatic";
    const row = byKey.get(key) ?? { userId, name, count: 0 };
    row.count += r.count;
    byKey.set(key, row);
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const pounds = (pence: number): string => `£${(pence / 100).toFixed(2)}`;

export const usageReportService = {
  async getMonth(orgId: string, requested?: string, now: Date = new Date()): Promise<UsageMonthView> {
    const today = londonToday(now);
    const month = requested ?? today.month;
    if (month > today.month || month < shiftMonth(today.month, -USAGE_MONTHS_BACK)) {
      throw new AppError(`Month must be the current month or one of the ${USAGE_MONTHS_BACK} before it`, 400);
    }

    const ctx = await loadContext(orgId);
    const isCurrentMonth = month === today.month;
    const daysInMonth = daysIn(month);
    const todayDay = isCurrentMonth ? today.day : daysInMonth;
    const fromEvents = usesEvents(ctx, month);
    const range = monthRange(month, month);
    const [daily, types, agents] = fromEvents
      ? await Promise.all([
          usageEventRepository.dailyTotals(orgId, range),
          usageEventRepository.typeTotals(orgId, range),
          usageEventRepository.agentTotals(orgId, range),
        ])
      : [[], [], []];

    const metrics = USAGE_METRICS.map((metric) => {
      const days = fromEvents ? dailyRows(month, metric, daily) : [];
      const used = fromEvents ? days[days.length - 1]!.total : legacyUsed(ctx, month, metric, today);
      const { allowance, source } = resolveAllowance(metric, agencyFigures(ctx, month), ctx.plan.allowances ?? {});
      const pricePence = priceOf(ctx.plan, metric);
      const projection = isCurrentMonth && used !== null ? projectUsage(used, todayDay, daysInMonth) : null;
      return {
        metric,
        label: USAGE_METRIC_LABELS[metric],
        used,
        allowance,
        allowanceSource: source,
        pricePence,
        projection,
        extraSoFarPence: extraPence(used, allowance, pricePence),
        projectedExtraPence: extraPence(projection, allowance, pricePence),
        status: usageStatus(used, allowance, projection),
        daily: days,
        byType: typeRows(metric, types),
        byAgent: agentRows(metric, agents),
      };
    });

    return {
      month,
      isCurrentMonth,
      todayDay,
      daysInMonth,
      planName: ctx.plan.name,
      breakdownFrom: ctx.firstEventAt ? ukDateString(ctx.firstEventAt) : null,
      metrics,
    };
  },

  async getMonths(orgId: string, count: number = AVERAGE_MONTHS, now: Date = new Date()): Promise<UsageHistoryView> {
    const today = londonToday(now);
    const ctx = await loadContext(orgId);
    const months = previousMonths(today.month, count);
    const totals = await totalsFor(orgId, ctx, months, today);
    return { months: months.map((m) => historyMonth(ctx, m, totals.get(m)!)) };
  },

  /** Used, allowance and price per metric this month: the same figures the page's cards show. */
  async getCurrentUsage(orgId: string, now: Date = new Date()): Promise<CurrentUsage> {
    const today = londonToday(now);
    const ctx = await loadContext(orgId);
    const totals = (await totalsFor(orgId, ctx, [today.month], today)).get(today.month)!;
    const figures = agencyFigures(ctx, today.month);

    const metrics = {} as Record<UsageMetric, CurrentMetricUsage>;
    for (const metric of USAGE_METRICS) {
      metrics[metric] = {
        used: totals[metric] ?? 0,
        allowance: resolveAllowance(metric, figures, ctx.plan.allowances ?? {}).allowance,
        pricePence: priceOf(ctx.plan, metric),
      };
    }
    return { month: today.month, day: today.day, daysInMonth: daysIn(today.month), metrics };
  },

  async getPlanFit(orgId: string, now: Date = new Date()): Promise<PlanFitView> {
    const today = londonToday(now);
    const ctx = await loadContext(orgId);
    const past = previousMonths(today.month, AVERAGE_MONTHS);
    const [totals, plans] = await Promise.all([
      totalsFor(orgId, ctx, [today.month, ...past], today),
      planService.list(orgId),
    ]);

    const current = totals.get(today.month)!;
    const daysInMonth = daysIn(today.month);
    const figures = agencyFigures(ctx, today.month);
    const atPace = (metric: UsageMetric): number => projectUsage(current[metric] ?? 0, today.day, daysInMonth);

    const extraNow = USAGE_METRICS.reduce((sum, metric) => {
      const { allowance } = resolveAllowance(metric, figures, ctx.plan.allowances ?? {});
      return sum + (extraPence(atPace(metric), allowance, priceOf(ctx.plan, metric)) ?? 0);
    }, 0);
    // Months the agency had no figures for are left out of both the sum and the divisor.
    const counted = past.filter((m) => hasFigures(ctx, m));
    const pastExtra = counted.reduce((sum, m) => sum + historyMonth(ctx, m, totals.get(m)!).extraPence, 0);

    const next = plans
      .filter((p) => p.isActive && p.isPublic && p.priceCents > ctx.plan.priceCents)
      .sort((a, b) => a.priceCents - b.priceCents || a.sortOrder - b.sortOrder)[0];

    const currentPlan = { code: ctx.plan.code, name: ctx.plan.name, monthlyPricePence: ctx.plan.priceCents };
    const base = {
      extraThisMonthAtPacePence: extraNow,
      averageExtraLast6Pence: Math.round(pastExtra / Math.max(1, counted.length)),
      currentPlan,
    };
    if (!next) {
      return { ...base, nextPlan: null, verdict: { kind: "top_plan", text: `${ctx.plan.name} is the biggest plan.` } };
    }

    // The same allowance rule as everywhere, on the bigger plan: an agency's override still wins there.
    const nextExtra = USAGE_METRICS.reduce((sum, metric) => {
      const { allowance } = resolveAllowance(metric, figures, next.allowances);
      return sum + (extraPence(atPace(metric), allowance, priceOf(next, metric)) ?? 0);
    }, 0);

    const difference = next.priceCents - ctx.plan.priceCents;
    const upgrade = difference + nextExtra < extraNow;
    return {
      ...base,
      nextPlan: { code: next.code, name: next.name, monthlyPricePence: next.priceCents, extraAtPacePence: nextExtra },
      verdict: upgrade
        ? { kind: "consider_upgrade", text: `${next.name} is estimated to cost less than ${ctx.plan.name} plus your extras this month.` }
        : { kind: "stay", text: `${next.name} costs ${pounds(difference)} more a month, so staying on ${ctx.plan.name} is estimated to cost less.` },
    };
  },

  /** `viewOnly` is true for a Super Admin signed in as the agency (the page then disables the switches). */
  async getAlertSettings(orgId: string, viewOnly = false): Promise<UsageAlertSettingsView> {
    if (!orgId) throw new AppError("No organisation in scope", 403);
    const row = await usageAlertSettingsRepository.find(orgId);
    return { emailAt80: row?.emailAt80 ?? true, emailWhenOver: row?.emailWhenOver ?? true, viewOnly };
  },

  async saveAlertSettings(orgId: string, settings: UsageAlertSettings, updatedBy: string | null): Promise<UsageAlertSettings> {
    if (!orgId) throw new AppError("No organisation in scope", 403);
    const row = await usageAlertSettingsRepository.upsert(orgId, settings, updatedBy);
    return { emailAt80: row.emailAt80, emailWhenOver: row.emailWhenOver };
  },
};
