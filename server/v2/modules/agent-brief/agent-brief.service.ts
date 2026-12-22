import {
  AGENT_BRIEF_LIST_LIMIT,
  type AgentBrief,
  type AgentBriefNote,
  type AgentBriefSwitchItem,
  type BriefDay,
} from "@shared/agent-brief/agent-brief.contract";
import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { ukDateString, ukMonthName, ukYearMonth } from "../../utils/london-dates";
import { activityLogService } from "../activity-log/activity-log.service";
import { agentProfileRepository } from "../agent-profile/agent-profile.repository";
import { loadSubjectContext } from "../agent-profile/agent-profile.context";
import { balancesRepository } from "../balances/balances.repository";
import { dailyBriefRepository } from "../daily-brief/daily-brief.repository";
import { buildTarget, resolveWindows, weekEndSunday } from "../daily-brief/daily-brief.math";
import { departuresService } from "../departures/departures.service";
import { organizationOverviewRepository } from "../organization-overview/organization-overview.repository";
import { effectiveOrgId } from "../organization-overview/organization-overview.service";
import { workingDaysLeftInMonth } from "../organization-overview/organization-overview-windows";
import {
  averagePerBooking,
  baseLabel,
  buildBookings,
  buildDepartures,
  buildEnquiries,
  buildLost,
  buildPayments,
  buildPoints,
  buildQuotes,
  buildTasks,
  buildTickets,
  buildTimeline,
  distinctCameInBy,
  roleLabel,
} from "./agent-brief.math";
import { agentBriefRepository } from "./agent-brief.repository";
import type { NoteRow } from "./agent-brief.types";

const DEPARTURE_DAYS = 7;
const PAYMENT_ROWS = 50;

/** Org admins (and platform admins inside an agency) only, the same gate as the Daily Brief. Returns the agency id. */
function assertBriefAccess(scope: Scope): string {
  if (scope.orgRole !== "org_admin" && scope.orgRole !== "platform_admin") {
    throw new AppError("You do not have permission to view the Agent brief", 403);
  }
  return effectiveOrgId(scope);
}

function toNote(row: NoteRow | null): AgentBriefNote {
  return row
    ? { body: row.body, updatedAt: row.updatedAt.toISOString(), updatedByName: row.updatedByName }
    : { body: "", updatedAt: null, updatedByName: null };
}

export const agentBriefService = {
  /** One person's day. Another agency's person (or an unknown id) is a 404 before any figure is read. */
  async getBrief(scope: Scope, userId: string, day: BriefDay, now: Date = new Date()): Promise<AgentBrief> {
    const orgId = assertBriefAccess(scope);
    const ctx = await loadSubjectContext(scope, userId);
    const subject = await agentProfileRepository.findSubjectUser(userId, orgId);
    if (!subject) throw new AppError("Agent not found", 404);

    const w = resolveWindows(day, now);
    const todayYmd = ukDateString(now);
    const weekEnd = weekEndSunday(todayYmd);
    const dayWindow = { from: w.dayStart, to: w.dayEnd };
    const { year, month } = ukYearMonth(w.dayStart);

    const [
      dayTotals, last7Totals, monthTotals, target,
      enquiryRows, quoteRows, bookingRows, lostRows, messagesSent,
      taskRows, ticketRows, note, roster,
      depRows, balanceRows,
      activity, lostCounts, aggregates,
    ] = await Promise.all([
      agentProfileRepository.getWindowTotals(ctx.subjectFilter, dayWindow),
      agentProfileRepository.getWindowTotals(ctx.subjectFilter, w.last7),
      agentProfileRepository.getWindowTotals(ctx.subjectFilter, w.month),
      agentBriefRepository.getMonthTarget(orgId, userId, year, month),
      agentBriefRepository.listEnquiries(orgId, userId, dayWindow, now, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.listQuotes(orgId, userId, dayWindow, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.listBookings(orgId, userId, dayWindow, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.listLost(orgId, userId, dayWindow, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.countMessagesSent(orgId, userId, dayWindow),
      agentBriefRepository.listOpenTasks(orgId, userId, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.listOpenTickets(orgId, userId, AGENT_BRIEF_LIST_LIMIT),
      agentBriefRepository.getNote(orgId, userId),
      organizationOverviewRepository.getTeamRoster(orgId),
      // Bounded: the next 7 days plus unpaid balances due by this Sunday; narrowed to this person below.
      departuresService.briefRows(scope, { days: DEPARTURE_DAYS, balanceDueByYmd: weekEnd }, now),
      balancesRepository.listPage({ orgId, branchId: null }, todayYmd, { filter: "all", agentId: userId, q: null, page: 1, pageSize: PAYMENT_ROWS }),
      // The counts are the Daily Brief's own (uncapped), so they agree with its agents table.
      organizationOverviewRepository.getActivityCounts(orgId, dayWindow),
      dailyBriefRepository.getLostCounts(orgId, dayWindow),
      agentBriefRepository.getDayAggregates(orgId, userId, dayWindow),
    ]);

    // The agent switcher: the sales roster plus this person (a manager is not on the roster), each with "N late".
    const people = new Map(roster.map((p) => [p.id, { id: p.id, name: p.name, avatarUrl: p.avatarUrl }] as const));
    const fullName = [subject.firstName, subject.lastName].filter(Boolean).join(" ").trim() || subject.name || subject.email || "Agent";
    if (!people.has(userId)) people.set(userId, { id: userId, name: fullName, avatarUrl: subject.image ?? null });
    const chipIds = [...people.keys()];
    const [taskLoads, ticketLoads, bookingAgents] = await Promise.all([
      dailyBriefRepository.getTaskLoad(orgId, chipIds, now),
      dailyBriefRepository.getTicketLoad(orgId, chipIds, now),
      dailyBriefRepository.getBookingAgents(orgId, depRows.map((r) => r.bookingId)),
    ]);
    const late = new Map<string, number>();
    for (const l of [...taskLoads, ...ticketLoads]) late.set(l.userId, (late.get(l.userId) ?? 0) + l.overdue);
    const switcher: AgentBriefSwitchItem[] = [...people.values()]
      .map((p) => ({ ...p, lateCount: late.get(p.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // The lists and what the points are built from
    const enquiries = buildEnquiries(enquiryRows);
    const quotes = buildQuotes(quoteRows);
    const bookings = buildBookings(bookingRows);
    const lost = buildLost(lostRows);
    // The lists are capped; the open and overdue counts are the same loads the "N late" chips use.
    const taskLoad = taskLoads.find((l) => l.userId === userId);
    const ticketLoad = ticketLoads.find((l) => l.userId === userId);
    const tasks = { ...buildTasks(taskRows, now), open: taskLoad?.open ?? 0, overdue: taskLoad?.overdue ?? 0 };
    const tickets = { ...buildTickets(ticketRows, now), open: ticketLoad?.open ?? 0, overdue: ticketLoad?.overdue ?? 0 };
    const myActivity = activity.find((a) => a.agentId === userId);
    const myLost = lostCounts.find((l) => l.agentId === userId)?.count ?? 0;
    const ownBookingIds = new Set(bookingAgents.filter((a) => a.agentId === userId).map((a) => a.bookingId));
    const departures = buildDepartures(depRows, ownBookingIds, todayYmd);
    const payments = buildPayments(balanceRows.rows, todayYmd, weekEnd);

    const workingDaysLeft = todayYmd.slice(0, 7) === w.monthKey ? workingDaysLeftInMonth(now) : 0;
    const monthTarget = buildTarget(target, monthTotals.profit, workingDaysLeft);

    const isHomeworker = ctx.memberships.some((m) => m.branchType === "homeworker");
    const activeBranches = ctx.memberships.filter((m) => m.isActive && m.branchType !== "homeworker").map((m) => m.branchName);

    return {
      day,
      date: w.date,
      generatedAt: now.toISOString(),
      agent: {
        id: userId,
        name: fullName,
        firstName: subject.firstName?.trim() || fullName.split(/\s+/)[0] || fullName,
        avatarUrl: subject.image ?? null,
        role: roleLabel(ctx.memberships.map((m) => m.orgRole), isHomeworker),
        base: baseLabel(activeBranches, isHomeworker),
        // Sign-in is only logged for password logins, so this is not reliable yet.
        onlineSince: null,
      },
      switcher,
      kpis: {
        dayProfit: dayTotals.profit,
        dayBookings: dayTotals.bookings,
        last7Profit: last7Totals.profit,
        monthProfit: monthTotals.profit,
        monthBookings: monthTotals.bookings,
        monthKey: w.monthKey,
        target: monthTarget,
        avgPerBooking: averagePerBooking(monthTotals.profit, monthTotals.bookings),
      },
      stats: {
        enquiries: myActivity?.enquiries ?? 0,
        enquirySources: distinctCameInBy(aggregates.enquirySources),
        quotes: myActivity?.quotesSent ?? 0,
        quotedValue: aggregates.quotedValue,
        quotedProfit: aggregates.quotedProfit,
        bookings: dayTotals.bookings,
        bookedValue: aggregates.bookedValue,
        lost: myLost,
        messagesSent,
        firstReplyMinutes: null,
        teamFirstReplyMinutes: null,
      },
      enquiries,
      quotes,
      bookings,
      lost,
      timeline: buildTimeline(enquiries, quotes, bookings, lost),
      tasks,
      tickets,
      points: buildPoints({
        day,
        firstName: subject.firstName?.trim() || fullName.split(/\s+/)[0] || fullName,
        monthName: ukMonthName(w.dayStart),
        todayYmd,
        enquiries,
        quotes,
        bookings,
        tasks,
        tickets,
        payments,
        departures,
        target: monthTarget,
      }),
      departures,
      payments,
      note: toNote(note),
    };
  },

  async getNote(scope: Scope, userId: string): Promise<AgentBriefNote> {
    const orgId = assertBriefAccess(scope);
    await loadSubjectContext(scope, userId);
    return toNote(await agentBriefRepository.getNote(orgId, userId));
  },

  /** Saves the running note. The activity log hears who wrote about whom, never what. */
  async saveNote(scope: Scope, userId: string, body: string): Promise<AgentBriefNote> {
    const orgId = assertBriefAccess(scope);
    await loadSubjectContext(scope, userId);
    await agentBriefRepository.upsertNote(orgId, userId, body, scope.userId);
    const subject = await agentProfileRepository.findSubjectUser(userId, orgId);
    activityLogService.recordEntity(
      scope,
      "agent_brief.note_update",
      { type: "user", id: userId, label: subject?.name ?? null },
      { summary: "Saved 1-to-1 notes in the Agent brief" },
    );
    return toNote(await agentBriefRepository.getNote(orgId, userId));
  },
};
