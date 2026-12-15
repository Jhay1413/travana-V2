import { organizationOverviewRepository } from "./organization-overview.repository";
import { effectiveOrgId } from "./organization-overview.service";
import { branchService } from "../branch/branch.service";
import type { Scope } from "../../utils/scope";
import { ukAddDays, ukDateString, ukStartOfDay, ukStartOfMonth, ukStartOfWeek, ukMonthEnd } from "../../utils/london-dates";
import { headlineWindows, trendMonths, trendRange, workingDaysLeftInMonth } from "./organization-overview-windows";
import {
  buildHeadline,
  buildProfitTrend,
  buildTeamActivity,
  buildTeamSales,
} from "./organization-overview-team.math";
import { buildTeamSalesCsv, teamSalesFilename } from "./organization-overview-team.csv";
import type {
  ActivityPeriod,
  HeadlineResponse,
  ProfitTrendResponse,
  TeamActivityResponse,
  TeamSalesResponse,
} from "./organization-overview-team.types";
import type { TeamRosterEntry } from "./organization-overview.types";
import { activityLogService } from "../activity-log/activity-log.service";

const DEFAULT_TREND_MONTHS = 6;

async function scopedOrg(scope: Scope, branchId?: string): Promise<string> {
  const orgId = effectiveOrgId(scope);
  if (branchId) await branchService.assertBranchInOrg(branchId, orgId);
  return orgId;
}

/**
 * The people set shared by team sales, team activity and agents-performance: the roster read
 * (sales agents + homeworkers, no suspended, branch members when a branch is selected). It
 * carries no figures and no ordering; callers sort from their own numbers.
 */
function loadRoster(orgId: string, branchId?: string): Promise<TeamRosterEntry[]> {
  return organizationOverviewRepository.getTeamRoster(orgId, branchId);
}

function periodWindows(now: Date) {
  const tomorrow = ukAddDays(ukStartOfDay(now), 1);
  return {
    today: { from: ukStartOfDay(now), to: tomorrow },
    week: { from: ukStartOfWeek(now), to: tomorrow },
    month: { from: ukStartOfMonth(now), to: ukMonthEnd(now) },
  };
}

export const organizationOverviewTeamService = {
  async getHeadline(scope: Scope, branchId?: string, now: Date = new Date()): Promise<HeadlineResponse> {
    const orgId = await scopedOrg(scope, branchId);
    const totals = await organizationOverviewRepository.getHeadlineTotals(orgId, headlineWindows(now), branchId);
    return buildHeadline(totals, workingDaysLeftInMonth(now));
  },

  async getTeamSales(scope: Scope, branchId?: string, now: Date = new Date()): Promise<TeamSalesResponse> {
    const orgId = await scopedOrg(scope, branchId);
    const [roster, totals] = await Promise.all([
      loadRoster(orgId, branchId),
      organizationOverviewRepository.getAgentPeriodTotals(orgId, periodWindows(now), branchId),
    ]);
    return buildTeamSales(roster, totals);
  },

  async exportTeamSalesCsv(scope: Scope, branchId?: string, now: Date = new Date()): Promise<{ csv: string; filename: string }> {
    const data = await organizationOverviewTeamService.getTeamSales(scope, branchId, now);
    const branchName = branchId ? (await branchService.getById(branchId, scope)).name : null;
    activityLogService.recordEntity(scope, "export.csv", { type: "team-sales" }, { summary: "Exported team sales to CSV" });
    return { csv: buildTeamSalesCsv(data), filename: teamSalesFilename(ukDateString(now), branchName) };
  },

  async getProfitTrend(
    scope: Scope,
    months: number = DEFAULT_TREND_MONTHS,
    branchId?: string,
    now: Date = new Date(),
  ): Promise<ProfitTrendResponse> {
    const orgId = await scopedOrg(scope, branchId);
    const list = trendMonths(months, now);
    const years = Array.from(new Set(list.map((m) => m.year)));
    const [rows, targetMaps] = await Promise.all([
      organizationOverviewRepository.getMonthlyProfit(orgId, trendRange(months, now), branchId),
      Promise.all(years.map((y) => organizationOverviewRepository.getOrgYearlyTargets(orgId, y, branchId))),
    ]);
    const targetsByYear = new Map(years.map((y, i) => [y, targetMaps[i]] as const));
    return { months, rows: buildProfitTrend(list, rows, targetsByYear) };
  },

  async getTeamActivity(
    scope: Scope,
    period: ActivityPeriod,
    branchId?: string,
    now: Date = new Date(),
  ): Promise<TeamActivityResponse> {
    const orgId = await scopedOrg(scope, branchId);
    // Only the requested period's window is queried.
    const window = periodWindows(now)[period];
    const roster = await loadRoster(orgId, branchId);
    const [counts, bookingCounts] = await Promise.all([
      organizationOverviewRepository.getActivityCounts(orgId, window, branchId, roster.map((p) => p.id)),
      organizationOverviewRepository.getAgentBookingCounts(orgId, window, branchId),
    ]);
    return buildTeamActivity(period, window, roster, counts, bookingCounts);
  },
};
