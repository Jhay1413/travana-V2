import {
  BRIEF_FEED_LIMIT,
  BRIEF_SCOPE_AGENCY,
  BRIEF_SCOPE_BRANCH_PREFIX,
  BRIEF_SCOPE_HOMEWORKERS,
  type BriefDay,
  type BriefScopeOption,
  type BriefTickResult,
  type DailyBrief,
} from "@shared/daily-brief/daily-brief.contract";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { ukAddDays, ukDateString, ukMonthName, ukStartOfDay } from "../../utils/london-dates";
import { organizationOverviewRepository } from "../organization-overview/organization-overview.repository";
import { effectiveOrgId } from "../organization-overview/organization-overview.service";
import { workingDaysLeftInMonth } from "../organization-overview/organization-overview-windows";
import { perBooking } from "../organization-overview/organization-overview.math";
import type { TeamRosterEntry } from "../organization-overview/organization-overview.types";
import { departuresService } from "../departures/departures.service";
import { dailyBriefRepository } from "./daily-brief.repository";
import {
  applyTicks,
  buildAgents,
  buildCounts,
  buildDepartureDays,
  buildFeed,
  buildMeetingDrafts,
  buildPayments,
  buildTarget,
  mergeCounts,
  resolveWindows,
  weekEndSunday,
} from "./daily-brief.math";
import type { BriefBookingAgent, BriefBranch, ResolvedScope } from "./daily-brief.types";

const DEPARTURE_DAYS = 7;
const OVERDUE_RECORD_CAP = 300;
const WIN_POOL = 50;

/** Org admins (and platform admins inside an agency) only. A branch manager or agent never gets a brief. */
function assertBriefAccess(scope: Scope): string {
  if (scope.orgRole !== "org_admin" && scope.orgRole !== "platform_admin") {
    throw new AppError("You do not have permission to view the Daily Brief", 403);
  }
  return effectiveOrgId(scope);
}

export function scopeOptions(branches: BriefBranch[]): BriefScopeOption[] {
  const shops = branches.filter((b) => b.branchType === "shop").map((b) => ({ key: `${BRIEF_SCOPE_BRANCH_PREFIX}${b.id}`, label: b.name }));
  const hasHomeworkers = branches.some((b) => b.branchType === "homeworker");
  return [
    { key: BRIEF_SCOPE_AGENCY, label: "Agency" },
    ...shops,
    ...(hasHomeworkers ? [{ key: BRIEF_SCOPE_HOMEWORKERS, label: "Homeworkers" }] : []),
  ];
}

/** "View for" -> the shop or homeworker branches. A shop of another agency (or an unknown id) is a 404. */
export function resolveScope(key: string, branches: BriefBranch[]): ResolvedScope {
  if (key === BRIEF_SCOPE_AGENCY) return { key, kind: "agency", branchId: null, homeworkerBranchIds: [], name: null };
  if (key === BRIEF_SCOPE_HOMEWORKERS) {
    const ids = branches.filter((b) => b.branchType === "homeworker").map((b) => b.id);
    if (ids.length === 0) throw new AppError("This agency has no homeworker branches", 404);
    return { key, kind: "homeworkers", branchId: null, homeworkerBranchIds: ids, name: "Homeworkers" };
  }
  if (key.startsWith(BRIEF_SCOPE_BRANCH_PREFIX)) {
    const id = key.slice(BRIEF_SCOPE_BRANCH_PREFIX.length);
    const shop = branches.find((b) => b.id === id && b.branchType === "shop");
    if (!shop) throw new AppError("Branch not found", 404);
    return { key, kind: "branch", branchId: shop.id, homeworkerBranchIds: [], name: shop.name };
  }
  throw new AppError("Invalid scope", 400);
}

/**
 * THE SCOPE RULE, used by every figure on the brief: a view is the set of branches (the deal's branch,
 * transaction.branch_id): one shop, all homeworker branches together, or undefined for the whole agency.
 * Profit, targets, counts, lost deals, wins, departures, payments and the feed all narrow by the deal's branch.
 * The feed follows it too where an entry names a deal; an entry that names only a person (a quote link) follows the
 * actor's roster membership. The agents table lists the view's roster (a shop's members; the homeworkers), each with their
 * own deals in those branches, plus anyone else who owns a deal there that day (a manager), so the table always adds up
 * to the count cards.
 */
function scopeBranchIds(scope: ResolvedScope): string[] | undefined {
  if (scope.kind === "branch") return scope.branchId ? [scope.branchId] : [];
  if (scope.kind === "homeworkers") return scope.homeworkerBranchIds;
  return undefined;
}

async function rosterFor(orgId: string, scope: ResolvedScope): Promise<TeamRosterEntry[]> {
  if (scope.kind === "branch") return organizationOverviewRepository.getTeamRoster(orgId, scope.branchId ?? undefined);
  const all = await organizationOverviewRepository.getTeamRoster(orgId);
  return scope.kind === "homeworkers" ? all.filter((p) => p.isHomeworker) : all;
}

/** Does a booking's deal sit in the scope's branches? */
function bookingInScope(agent: BriefBookingAgent | undefined, branchIds: string[] | undefined): boolean {
  if (!branchIds) return true;
  return Boolean(agent?.branchId && branchIds.includes(agent.branchId));
}

export const dailyBriefService = {
  async getBrief(scope: Scope, day: BriefDay, scopeKey: string, now: Date = new Date()): Promise<DailyBrief> {
    const orgId = assertBriefAccess(scope);
    const branches = await dailyBriefRepository.listBranches(orgId);
    const resolved = resolveScope(scopeKey, branches);
    const branchIds = scopeBranchIds(resolved);
    const w = resolveWindows(day, now);
    const todayYmd = ukDateString(now);
    const todayStart = ukStartOfDay(now);
    const yesterdayWindow = { from: ukAddDays(todayStart, -1), to: todayStart };
    const dayWindow = { from: w.dayStart, to: w.dayEnd };
    const agencyView = resolved.kind === "agency";
    const weekEnd = weekEndSunday(todayYmd);

    const roster = await rosterFor(orgId, resolved);
    const rosterIds = roster.map((p) => p.id);

    const [
      totals, target, activity, bookingCounts, lost,
      agencyActivity, agencyBookings, agencyLost,
      prevActivity, prevBookings, prevLost,
      ticks, feedRows, wins, depRows, signedIn, yesterdayActivity,
    ] = await Promise.all([
      organizationOverviewRepository.getWindowTotals(orgId, { day: dayWindow, dayPrev: w.prev, last7: w.last7, month: w.month }, branchIds),
      organizationOverviewRepository.getOrgMonthlyTarget(orgId, w.dayStart, branchIds),
      organizationOverviewRepository.getActivityCounts(orgId, dayWindow, branchIds),
      organizationOverviewRepository.getAgentBookingCounts(orgId, dayWindow, branchIds),
      dailyBriefRepository.getLostCounts(orgId, dayWindow, branchIds),
      // A scoped view also shows the agency's own figure beside its share ("N of M across the agency").
      agencyView ? Promise.resolve([]) : organizationOverviewRepository.getActivityCounts(orgId, dayWindow),
      agencyView ? Promise.resolve([]) : organizationOverviewRepository.getAgentBookingCounts(orgId, dayWindow),
      agencyView ? Promise.resolve([]) : dailyBriefRepository.getLostCounts(orgId, dayWindow),
      agencyView ? organizationOverviewRepository.getActivityCounts(orgId, w.prev) : Promise.resolve([]),
      agencyView ? organizationOverviewRepository.getAgentBookingCounts(orgId, w.prev) : Promise.resolve([]),
      agencyView ? dailyBriefRepository.getLostCounts(orgId, w.prev) : Promise.resolve([]),
      dailyBriefRepository.listTicks(orgId, w.date),
      dailyBriefRepository.findFeed(orgId, dayWindow, branchIds ? { branchIds, actorIds: rosterIds } : null, BRIEF_FEED_LIMIT),
      dailyBriefRepository.getDayBookings(orgId, dayWindow, WIN_POOL, branchIds),
      // Bounded: the next 7 days plus unpaid balances due by this Sunday; the shop narrows in SQL.
      departuresService.briefRows(scope, { days: DEPARTURE_DAYS, balanceDueByYmd: weekEnd }, now, resolved.kind === "branch" ? (resolved.branchId ?? undefined) : undefined),
      day === "today" ? dailyBriefRepository.getSignedInUserIds(orgId, { from: todayStart, to: ukAddDays(todayStart, 1) }) : Promise.resolve([]),
      day === "today" ? organizationOverviewRepository.getActivityCounts(orgId, yesterdayWindow) : Promise.resolve([]),
    ]);

    const current = mergeCounts(activity, bookingCounts, lost);
    const agency = agencyView ? current : mergeCounts(agencyActivity, agencyBookings, agencyLost);
    const previous = agencyView ? mergeCounts(prevActivity, prevBookings, prevLost) : null;

    // Whoever owns a deal in the view but is not on its roster (a manager, an admin) gets a row anyway, so the table
    // adds up to the cards.
    const onRoster = new Set(rosterIds);
    const extraIds = [...current.entries()]
      .filter(([id, c]) => !onRoster.has(id) && c.enquiries + c.quotes + c.bookings + c.lost > 0)
      .map(([id]) => id);
    const extraPeople = await dailyBriefRepository.getPeople(orgId, extraIds);
    const extras: TeamRosterEntry[] = extraPeople.map((p) => ({
      id: p.id,
      name: p.name,
      firstName: p.name.split(/\s+/)[0] ?? p.name,
      avatarUrl: p.avatarUrl,
      isHomeworker: false,
      branches: [],
      target: 0,
    }));
    const tableRoster = [...roster, ...extras];
    const tableIds = tableRoster.map((p) => p.id);
    const [taskLoads, ticketLoads, overdue] = await Promise.all([
      dailyBriefRepository.getTaskLoad(orgId, tableIds, now),
      dailyBriefRepository.getTicketLoad(orgId, tableIds, now),
      dailyBriefRepository.getOverdueRecords(orgId, tableIds, now, OVERDUE_RECORD_CAP),
    ]);

    // Profit, counts, target
    const workingDaysLeft = todayYmd.slice(0, 7) === w.monthKey ? workingDaysLeftInMonth(now) : 0;
    const monthTarget = buildTarget(target, totals.month.profit, workingDaysLeft);
    const kpis = {
      day: { profit: totals.day.profit, bookings: totals.day.bookings },
      dayVsLastWeek: agencyView ? { profit: totals.dayPrev.profit, bookings: totals.dayPrev.bookings } : null,
      last7: { profit: totals.last7.profit, bookings: totals.last7.bookings },
      month: { profit: totals.month.profit, bookings: totals.month.bookings, monthKey: w.monthKey },
      target: monthTarget,
      avgPerBooking: perBooking(totals.month.profit, totals.month.bookings),
    };
    const counts = buildCounts(current, agency, previous);
    const agents = buildAgents(tableRoster, current, taskLoads, ticketLoads, overdue, now);

    // Departures and payments: the bounded read, narrowed to the view by each deal's branch.
    const agentRows = await dailyBriefRepository.getBookingAgents(orgId, depRows.map((r) => r.bookingId));
    const agentByBooking = new Map(agentRows.map((a) => [a.bookingId, a] as const));
    const scoped = depRows.filter((r) => bookingInScope(agentByBooking.get(r.bookingId), branchIds));
    const departures = buildDepartureDays(scoped, agentByBooking, todayYmd, DEPARTURE_DAYS);
    const payments = buildPayments(scoped, agentByBooking, todayYmd);

    // Morning meeting
    const signedInSet = new Set(signedIn);
    const enquiriesYesterday = new Map(yesterdayActivity.map((a) => [a.agentId, a.enquiries] as const));
    const checkIn =
      day === "today"
        ? roster.filter((p) => !signedInSet.has(p.id) && (enquiriesYesterday.get(p.id) ?? 0) === 0).map((p) => ({ id: p.id, name: p.name }))
        : [];
    const drafts = buildMeetingDrafts({
      day,
      todayYmd,
      monthName: ukMonthName(w.dayStart),
      wins,
      agentFirstNames: new Map(tableRoster.map((p) => [p.id, p.firstName] as const)),
      payments: payments.rows,
      departures,
      agents: agents.rows,
      checkIn,
      target: monthTarget,
    });

    return {
      day,
      date: w.date,
      scope: resolved.key,
      scopeName: resolved.name,
      scopes: scopeOptions(branches),
      generatedAt: now.toISOString(),
      kpis,
      counts,
      agents,
      meeting: { date: w.date, points: applyTicks(drafts, ticks) },
      feed: buildFeed(feedRows),
      departures,
      payments,
    };
  },

  /** Ticks or unticks one talking point for the whole agency. Only today and yesterday (UK) can be changed. */
  async setMeetingTick(scope: Scope, pointKey: string, date: string, ticked: boolean, now: Date = new Date()): Promise<BriefTickResult> {
    const orgId = assertBriefAccess(scope);
    const today = ukDateString(now);
    const yesterday = ukDateString(ukAddDays(ukStartOfDay(now), -1));
    if (date !== today && date !== yesterday) throw new AppError("Only today's or yesterday's meeting can be ticked", 400);
    if (ticked) await dailyBriefRepository.addTick(orgId, date, pointKey, scope.userId);
    else await dailyBriefRepository.removeTick(orgId, date, pointKey);
    return { key: pointKey, date, ticked };
  },
};
