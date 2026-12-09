import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import { ukAddDays, ukDateString } from "../../utils/london-dates";
import { branchService } from "../branch/branch.service";
import { bookingChecklistService } from "../booking-checklist/booking-checklist.service";
import { bookingChecklistSync } from "../booking-checklist/booking-checklist-sync.service";
import { departuresRepository } from "./departures.repository";
import { balancesDueDates, bucketNotPaid, canComplete, patchFor, stampFor, stampWhat, summarise, toDepartureRow, withStored } from "./departures.math";
import type { DepartureAccess, DepartureCheckKey, DepartureFilter, DepartureRawRow, DepartureRow, DepartureSummary } from "./departures.types";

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

export const departuresService = {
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
