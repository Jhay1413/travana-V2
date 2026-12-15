import {
  EMPTY_TRIP_FILTERS,
  TRIP_KINDS,
  TRIP_LIMITS,
  TRIP_STATUSES,
  TRIP_STATUS_LABELS,
  type TripBar,
  type TripBoardResponse,
  type TripBulkReassignInput,
  type TripBulkReassignResult,
  type TripCalendarResponse,
  type TripFilters,
  type TripGroup,
  type TripGroupKey,
  type TripItemsResponse,
  type TripKind,
  type TripOptionsResponse,
  type TripRow,
  type TripSavedView,
  type TripSummaryResponse,
  type TripTotals,
} from "@shared/trip-explorer/trip-explorer.contract";
import { AppError } from "../../utils/error-handler";
import { NO_ORGANISATION_CODE } from "../../utils/no-organisation";
import type { OrgRole, Scope } from "../../utils/scope";
import { opportunitiesService } from "../opportunities/opportunities.service";
import { transactionService } from "../transaction/transaction.service";
import { buildTripCsv } from "./trip-explorer.csv";
import { addMonthsToMonthKey, calendarMonths, londonToday, resolveBounds } from "./trip-explorer.dates";
import { KIND_LABELS_PLURAL, monthLabel, statusLabel, uniqueStatusLabel } from "./trip-explorer.labels";
import { tripExplorerRepository } from "./trip-explorer.repository";
import type {
  ParsedExportQuery,
  ParsedItemsQuery,
  ParsedSummaryQuery,
  TripGroupRaw,
  TripQuery,
  TripRowRaw,
  TripTotalsRaw,
  TripViewRow,
} from "./trip-explorer.types";
import { tripFiltersSchema } from "./trip-explorer.validator";
import { activityLogService } from "../activity-log/activity-log.service";

/** Who may reassign deals in bulk. DEFAULT (owner decision 11 Dec): admins and shop managers. Change it here only. */
export const REASSIGN_ROLES: readonly OrgRole[] = ["org_admin", "branch_manager", "platform_admin"];

export const VIEWS_LIMIT_CODE = "trip_views_limit";

const totals = (t: TripTotalsRaw): TripTotals => ({ count: t.count, price: t.price, profit: t.profit, guests: t.guests, pricedCount: t.pricedCount });
const EMPTY: TripTotalsRaw = { count: 0, price: 0, profit: 0, guests: 0, pricedCount: 0 };
const sumPence = (a: number, b: number): number => Math.round((a + b) * 100) / 100;

function toQuery(filters: TripFilters, now: Date): TripQuery {
  return { filters, bounds: resolveBounds(filters, now) };
}

function toRow(r: TripRowRaw): TripRow {
  return { ...r, createdAt: r.createdAt.toISOString() };
}

/** Status label: plain ("Lost") when one kind is showing, "Lost (quote)" only when every kind is. */
function statusText(key: string, kind: TripFilters["kind"]): string {
  return kind === "all" ? uniqueStatusLabel(key) : statusLabel(key);
}

function groupLabel(group: TripGroupKey, g: TripGroupRaw, kind: TripFilters["kind"]): string {
  switch (group) {
    case "status": return statusText(g.key, kind);
    case "kind": return KIND_LABELS_PLURAL[g.key as TripKind] ?? g.key;
    case "agent": return g.key === "" ? "Unassigned" : g.label || "Unknown";
    case "month": return g.key === "" ? "No travel date" : monthLabel(g.key);
    case "destination": return g.key === "" ? "No destination" : g.key;
    case "none": return g.key;
  }
}

function requireOrg(scope: Scope): string {
  if (!scope.orgId) throw new AppError("Select an organisation first", 403, true, NO_ORGANISATION_CODE);
  return scope.orgId;
}

function requireUser(scope: Scope): string {
  if (!scope.userId) throw new AppError("You need to be signed in", 401);
  return scope.userId;
}

function toView(row: TripViewRow): TripSavedView {
  // Stored filters were validated on the way in; re-reading them through the same schema keeps old shapes working.
  const parsed = tripFiltersSchema.safeParse(row.filters);
  return { id: row.id, name: row.name, filters: parsed.success ? parsed.data : { ...EMPTY_TRIP_FILTERS }, createdAt: row.createdAt.toISOString() };
}

export const tripExplorerService = {
  async getItems(scope: Scope, q: ParsedItemsQuery, now: Date = new Date()): Promise<TripItemsResponse> {
    const query = toQuery(q.filters, now);
    // The total comes from the same query as the rows. Only a page past the end (no rows to read it from) needs a count.
    const { rows, total } = await tripExplorerRepository.findPage(
      scope, query, { sort: q.sort, dir: q.dir, groupBy: q.groupBy },
      { offset: (q.page - 1) * q.pageSize, limit: q.pageSize },
    );
    const count = total ?? (q.page > 1 ? (await tripExplorerRepository.totals(scope, query)).count : 0);
    return { items: rows.map(toRow), total: count, page: q.page, pageSize: q.pageSize };
  },

  async getSummary(scope: Scope, q: ParsedSummaryQuery, now: Date = new Date()): Promise<TripSummaryResponse> {
    const raw = await tripExplorerRepository.summary(scope, toQuery(q.filters, now), q.groupBy);
    const all = TRIP_KINDS.reduce<TripTotalsRaw>(
      (acc, k) => ({
        count: acc.count + raw.sections[k].count,
        price: sumPence(acc.price, raw.sections[k].price),
        profit: sumPence(acc.profit, raw.sections[k].profit),
        guests: acc.guests + raw.sections[k].guests,
        pricedCount: acc.pricedCount + raw.sections[k].pricedCount,
      }),
      EMPTY,
    );
    const groups: TripGroup[] = raw.groups.map((g) => ({ ...totals(g), key: g.key, label: groupLabel(q.groupBy, g, q.filters.kind) }));
    const bars = (b: Array<{ key: string; label: string; value: number }>, label: (key: string, raw: string) => string): TripBar[] =>
      b.map((x) => ({ key: x.key, label: label(x.key, x.label), value: x.value }));
    return {
      sections: {
        all: totals(all),
        enquiry: totals(raw.sections.enquiry),
        quote: totals(raw.sections.quote),
        booking: totals(raw.sections.booking),
      },
      totals: totals(raw.totals),
      groups,
      charts: {
        countByStatus: bars(raw.countByStatus, (key) => statusText(key, q.filters.kind)),
        profitByAgent: bars(raw.profitByAgent, (key, name) => (key === "" ? "Unassigned" : name || "Unknown")),
        priceByTravelMonth: bars(raw.priceByTravelMonth, (key) => monthLabel(key)),
        priceByDestination: bars(raw.priceByDestination, (key) => key),
      },
    };
  },

  /** kind = all: one column per kind. Otherwise one column per stored status of that kind. */
  async getBoard(scope: Scope, filters: TripFilters, now: Date = new Date()): Promise<TripBoardResponse> {
    const kind = filters.kind;
    const raw = await tripExplorerRepository.board(scope, toQuery(filters, now), kind === "all");
    const find = (key: string) => raw.find((c) => c.key === key);
    const column = (key: string, label: string, kind: TripKind) => {
      const found = find(key);
      return { key, label, kind, ...totals(found ?? EMPTY), items: (found?.items ?? []).map(toRow) };
    };
    if (kind === "all") {
      return { columns: TRIP_KINDS.map((k) => column(k, KIND_LABELS_PLURAL[k], k)) };
    }
    return {
      columns: TRIP_STATUSES[kind].map((s) => {
        const key = `${kind}:${s}`;
        return column(key, TRIP_STATUS_LABELS[key] ?? s, kind);
      }),
    };
  },

  /** 12 months from the current UK month, by travel date. Months with nothing in them are still returned. */
  async getCalendar(scope: Scope, filters: TripFilters, now: Date = new Date()): Promise<TripCalendarResponse> {
    const months = calendarMonths(TRIP_LIMITS.calendarMonths, now);
    const last = months[months.length - 1] as string;
    const raw = await tripExplorerRepository.calendar(scope, toQuery(filters, now), months[0] as string, addMonthsToMonthKey(last, 1));
    return {
      months: months.map((month) => {
        const found = raw.find((m) => m.month === month);
        return { month, ...totals(found ?? EMPTY), items: (found?.items ?? []).map(toRow) };
      }),
    };
  },

  /** The agents the caller can filter by and reassign to: the old Opportunities picker, unchanged. */
  async getAgents(scope: Scope): Promise<Array<{ id: string; name: string }>> {
    const [agents, nonDeal] = await Promise.all([
      opportunitiesService.getAgents(scope),
      tripExplorerRepository.findNonDealUserIds(scope.orgId || null),
    ]);
    const excluded = new Set(nonDeal);
    // People whose only role is referral agent or social media manager cannot work deals: not to filter by, not to move deals to.
    return agents
      .filter((a) => !excluded.has(a.id))
      .map((a) => ({ id: a.id, name: a.name?.trim() || a.firstName?.trim() || "Unknown" }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  },

  async getOptions(scope: Scope): Promise<TripOptionsResponse> {
    const [agents, destinations] = await Promise.all([tripExplorerService.getAgents(scope), tripExplorerRepository.destinations(scope)]);
    return { agents, destinations, canReassign: REASSIGN_ROLES.includes(scope.orgRole) };
  },

  /** A CSV of the filtered set in the requested sort, capped at exportMaxRows. `ids` limits it to a selection. */
  async exportCsv(
    scope: Scope,
    q: ParsedExportQuery,
    now: Date = new Date(),
  ): Promise<{ csv: string; filename: string; rows: number; truncated: boolean }> {
    // A selection wins over the filters: the ticked rows are exported whatever the filters say (the scope still applies).
    const filters = q.ids.length ? EMPTY_TRIP_FILTERS : q.filters;
    const found = await tripExplorerRepository.findRows(
      scope, toQuery(filters, now), { sort: q.sort, dir: q.dir, groupBy: "none" },
      { offset: 0, limit: TRIP_LIMITS.exportMaxRows + 1 },
      { ids: q.ids.length ? q.ids : undefined },
    );
    const truncated = found.length > TRIP_LIMITS.exportMaxRows;
    const rows = truncated ? found.slice(0, TRIP_LIMITS.exportMaxRows) : found;
    activityLogService.recordEntity(scope, "export.csv", { type: "trip-explorer" }, { summary: `Exported ${rows.length} Trip Explorer rows to CSV`, metadata: { rows: rows.length, truncated, selected: q.ids.length } });
    return { csv: buildTripCsv(rows.map(toRow), q.columns), filename: `trip-explorer-${londonToday(now)}.csv`, rows: rows.length, truncated };
  },

  // ---- saved views ----

  async listViews(scope: Scope): Promise<TripSavedView[]> {
    const rows = await tripExplorerRepository.listViews(requireOrg(scope), requireUser(scope));
    return rows.map(toView);
  },

  async createView(scope: Scope, input: { name: string; filters: TripFilters }): Promise<TripSavedView> {
    const orgId = requireOrg(scope);
    const userId = requireUser(scope);
    const name = input.name.trim();
    if (name.length < 1 || name.length > TRIP_LIMITS.savedViewNameMax) {
      throw new AppError(`The name must be 1 to ${TRIP_LIMITS.savedViewNameMax} characters`, 400);
    }
    if ((await tripExplorerRepository.countViews(orgId, userId)) >= TRIP_LIMITS.savedViewsMax) {
      throw new AppError(`You can save up to ${TRIP_LIMITS.savedViewsMax} views. Remove one first.`, 409, true, VIEWS_LIMIT_CODE);
    }
    const row = await tripExplorerRepository.createView(orgId, userId, name, { ...input.filters });
    return toView(row);
  },

  /** Only the caller's own views can be removed; anybody else's looks like it does not exist. */
  async deleteView(scope: Scope, id: string): Promise<void> {
    const removed = await tripExplorerRepository.deleteView(requireOrg(scope), requireUser(scope), id);
    if (!removed) throw new AppError("View not found", 404);
  },

  // ---- bulk reassign ----

  /**
   * Moves each deal through the existing transactionService.updateTransaction, so shop/homeworker re-homing, the
   * write scope and the task reassignment are exactly what the Pipeline's own reassign does. A failure never stops the batch.
   */
  async reassign(scope: Scope, input: TripBulkReassignInput): Promise<TripBulkReassignResult> {
    if (!REASSIGN_ROLES.includes(scope.orgRole)) {
      throw new AppError("You do not have permission to reassign deals", 403);
    }
    requireOrg(scope);
    const agents = await tripExplorerService.getAgents(scope);
    if (!agents.some((a) => a.id === input.agentId)) {
      throw new AppError("You cannot move deals to that agent", 400);
    }
    const result: TripBulkReassignResult = { moved: 0, failed: [] };
    for (const transactionId of Array.from(new Set(input.transactionIds))) {
      try {
        await transactionService.updateTransaction(transactionId, { user_id: input.agentId }, scope);
        result.moved += 1;
      } catch (err) {
        if (!(err instanceof AppError)) console.error("[trip-explorer] reassign failed:", err);
        result.failed.push({ transactionId, reason: err instanceof AppError ? err.message : "Could not move this deal" });
      }
    }
    return result;
  },
};
