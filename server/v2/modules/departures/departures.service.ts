import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { ukAddDays, ukDateString } from "../../utils/london-dates";
import { branchService } from "../branch/branch.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { bookingChecklistService } from "../booking-checklist/booking-checklist.service";
import { bookingChecklistSync } from "../booking-checklist/booking-checklist-sync.service";
import { departuresRepository } from "./departures.repository";
import { balancesDueDates, bucketNotPaid, canComplete, patchFor, stampFor, stampWhat, summarise, toDepartureRow, withStored } from "./departures.math";
import {
  DEFAULT_BALANCE_SHOW,
  DEFAULT_TICKET_SHOW,
  DEPARTURE_LIST_LIMITS,
  type DepartureFacets,
  type PagedDepartures,
} from "@shared/departures/departures-list.contract";
import type {
  BalancesPageFilter, BalancesPageInput, DepartureAccess, DepartureCheckKey, DepartureFilter, DepartureRawRow, DepartureRow,
  DepartureSummary, RawPage, TicketsPageFilter, TicketsPageInput,
} from "./departures.types";

const DEFAULT_DAYS = 7;

/**
 * Org admins and platform admins see the organisation, a branch manager only their branch. No
 * organisation (or a manager with no branch) fails closed with 403.
 */
export function resolveAccess(scope: Scope): DepartureAccess {
  if (!scope.orgId) throw new AppError("Select an organisation first", 403);
  if (scope.orgRole === "org_admin" || scope.orgRole === "platform_admin") {
    return { orgId: scope.orgId, branchId: null };
  }
  if (!scope.branchId) throw new AppError("No branch context", 403);
  return { orgId: scope.orgId, branchId: scope.branchId };
}

/**
 * resolveAccess, optionally narrowed to one branch. A branch manager may only ask for their own
 * branch (403 otherwise); org and platform admins may pick any branch of the organisation (404 if not in it).
 */
export async function resolveAccessFor(scope: Scope, requestedBranchId?: string): Promise<DepartureAccess> {
  const base = resolveAccess(scope);
  if (!requestedBranchId) return base;
  if (base.branchId) {
    if (requestedBranchId !== base.branchId) throw new AppError("No access to that branch", 403);
    return base;
  }
  await branchService.assertBranchInOrg(requestedBranchId, base.orgId);
  return { orgId: base.orgId, branchId: requestedBranchId };
}

/**
 * The rows of a list query, after bringing the derived ticks of those bookings in line with the data. Best effort:
 * a failing sync (it never throws) leaves the rows exactly as stored. Re-reads only when something changed.
 */
async function listRowsSynced(filter: DepartureFilter): Promise<DepartureRawRow[]> {
  const raw = await departuresRepository.listRows(filter);
  const changed = await bookingChecklistSync.syncMany(raw.map((r) => r.bookingId));
  return changed > 0 ? departuresRepository.listRows(filter) : raw;
}

/** A page read, after syncing the derived ticks of the bookings on it; read again only when something changed. */
async function pageSynced(read: () => Promise<RawPage>): Promise<RawPage> {
  const page = await read();
  const changed = await bookingChecklistSync.syncMany(page.rows.map((r) => r.bookingId));
  return changed > 0 ? read() : page;
}

/** Distinct, non-empty names, sorted the way the page always sorted its dropdowns. */
export function distinctSorted(values: string[]): string[] {
  return [...new Set(values.filter((v) => v.trim() !== ""))].sort((a, b) => a.localeCompare(b));
}

/** The brief polls every minute, so the derived-tick sync runs for an agency at most this often. */
const BRIEF_SYNC_INTERVAL_MS = 10 * 60_000;
const briefSyncedAt = new Map<string, number>();

export const departuresService = {
  /**
   * The Daily Brief's read: departures from today up to and including today + days, plus unpaid balances due on or before
   * `balanceDueByYmd` (overdue included). Bounded, and it does NOT sync the derived ticks on every call: the sync runs
   * for the agency at most once per 10 minutes, over just these rows. `branchId` narrows to one shop.
   */
  async briefRows(
    scope: Scope,
    opts: { days: number; balanceDueByYmd: string },
    now: Date = new Date(),
    branchId?: string,
  ): Promise<DepartureRow[]> {
    const access = await resolveAccessFor(scope, branchId);
    const today = ukDateString(now);
    const filter = { ...access, fromYmd: today, toExclYmd: ukDateString(ukAddDays(now, opts.days + 1)), balanceDueByYmd: opts.balanceDueByYmd };
    let raw = await departuresRepository.listBriefRows(filter);
    const last = briefSyncedAt.get(access.orgId) ?? 0;
    if (now.getTime() - last >= BRIEF_SYNC_INTERVAL_MS) {
      briefSyncedAt.set(access.orgId, now.getTime());
      const changed = await bookingChecklistSync.syncMany(raw.map((r) => r.bookingId));
      if (changed > 0) raw = await departuresRepository.listBriefRows(filter);
    }
    return raw.map((r) => toDepartureRow(r, today));
  },

  /** Departures from `from` (default today, London) up to the exclusive `to`, soonest first; `limit` keeps the first N. */
  async list(
    scope: Scope,
    from?: string,
    to?: string,
    now: Date = new Date(),
    branchId?: string,
    limit?: number,
  ): Promise<{ rows: DepartureRow[] }> {
    const access = await resolveAccessFor(scope, branchId);
    const raw = await listRowsSynced({
      ...access,
      fromYmd: from ?? ukDateString(now),
      toExclYmd: to ?? null,
      ...(limit ? { limit } : {}),
    });
    const today = ukDateString(now);
    return { rows: raw.map((r) => toDepartureRow(r, today)) };
  },

  /**
   * One page of the Tickets list (live bookings travelling today or later). Searched, filtered and ordered in SQL. The
   * page's own bookings are synced first, and the page is read again when that changed anything.
   */
  async ticketsPage(scope: Scope, input: TicketsPageInput, now: Date = new Date()): Promise<PagedDepartures<DepartureRow>> {
    const access = await resolveAccessFor(scope, input.branchId);
    const today = ukDateString(now);
    const pageSize = input.pageSize ?? DEPARTURE_LIST_LIMITS.pageSize;
    const page = input.page ?? 1;
    const filter: TicketsPageFilter = {
      ...access,
      todayYmd: today,
      show: input.show ?? DEFAULT_TICKET_SHOW,
      q: input.q?.trim() || null,
      operator: input.operator || null,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    };
    const raw = await pageSynced(() => departuresRepository.findTicketsPage(filter));
    return { rows: raw.rows.map((r) => toDepartureRow(r, today)), total: raw.total, page, pageSize };
  },

  /** One page of the Balances list: balance due now first, then soonest departure. Same rules as ticketsPage. */
  async balancesPage(scope: Scope, input: BalancesPageInput, now: Date = new Date()): Promise<PagedDepartures<DepartureRow>> {
    const access = await resolveAccessFor(scope, input.branchId);
    const today = ukDateString(now);
    const pageSize = input.pageSize ?? DEPARTURE_LIST_LIMITS.pageSize;
    const page = input.page ?? 1;
    const filter: BalancesPageFilter = {
      ...access,
      todayYmd: today,
      show: input.show ?? DEFAULT_BALANCE_SHOW,
      q: input.q?.trim() || null,
      supplier: input.supplier || null,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    };
    const raw = await pageSynced(() => departuresRepository.findBalancesPage(filter));
    return { rows: raw.rows.map((r) => toDepartureRow(r, today)), total: raw.total, page, pageSize };
  },

  /**
   * The tab badges, status-line counts and dropdown options over the whole scope (upcoming live bookings). The whole
   * scope is synced first, exactly as the unpaged list read did, so the counts follow the data.
   */
  async facets(scope: Scope, branchId?: string, now: Date = new Date()): Promise<DepartureFacets> {
    const access = await resolveAccessFor(scope, branchId);
    const today = ukDateString(now);
    const ids = await departuresRepository.listBookingIds({ ...access, fromYmd: today, toExclYmd: null });
    await bookingChecklistSync.syncMany(ids);
    const raw = await departuresRepository.findFacets({ ...access, todayYmd: today });
    const names = distinctSorted(raw.operatorNames);
    return { ticketCounts: raw.ticketCounts, balanceCounts: raw.balanceCounts, operators: names, suppliers: names };
  },

  /** Counts for today up to and including today + days, from one list query. */
  async summary(
    scope: Scope,
    days: number = DEFAULT_DAYS,
    now: Date = new Date(),
    branchId?: string,
  ): Promise<DepartureSummary> {
    const access = await resolveAccessFor(scope, branchId);
    const today = ukDateString(now);
    const [raw, candidates] = await Promise.all([
      listRowsSynced({
        ...access,
        fromYmd: today,
        // Day N itself counts ("next 7 days" = today up to and including today + 7).
        toExclYmd: ukDateString(ukAddDays(now, days + 1)),
      }),
      departuresRepository.listBalanceCandidates({ ...access, fromYmd: today, toExclYmd: null }),
    ]);
    return {
      ...summarise(raw.map((r) => toDepartureRow(r, today)), today, days),
      balancesDueByDeparture: bucketNotPaid(balancesDueDates(candidates, today), today),
    };
  },

  /** Tick or untick one check on an in-scope booking, stamp who did it, and return the updated row. */
  async setCheck(
    scope: Scope,
    bookingId: string,
    key: DepartureCheckKey,
    value: boolean,
    now: Date = new Date(),
  ): Promise<DepartureRow> {
    const access = resolveAccess(scope);
    const raw = await departuresRepository.findRow({ ...access, fromYmd: null, toExclYmd: null, bookingId });
    if (!raw) throw new AppError("Booking not found", 404);
    const today = ukDateString(now);
    const current = toDepartureRow(raw, today);

    if (key === "completed" && value && !canComplete(current.checks)) {
      throw new AppError("Tick the four checks first", 400);
    }

    const byName = scope.userId ? await departuresRepository.findUserName(scope.userId) : null;
    if (key === "fullyPaid") {
      // The paid tick is not part of the checklist: unchanged path.
      const stamp = stampFor(scope.userId, byName, now, stampWhat(key, value));
      const stored = await departuresRepository.upsertCheck(access.orgId, bookingId, patchFor(key, value), stamp);
      if (value && !current.checks.fullyPaid) {
        activityLogService.recordEntity(scope, "departure.paid", { type: "booking", id: bookingId, label: current.clientName }, { summary: "Marked a booking fully paid" });
      }
      return withStored(current, stored, today);
    }
    // The four checks and completed go through the checklist, which also knows the derived ticks.
    const { stored, notice } = await bookingChecklistService.applyDepartureCheck({
      bookingId,
      key,
      value,
      actor: { type: "staff", id: scope.userId, name: byName },
      stampWhat: stampWhat(key, value),
      now,
    });
    const row = withStored(current, stored, today);
    return notice ? { ...row, notice } : row;
  },
};
