import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { branchMembers, tripExplorerViews, userOrgRoles } from "@shared/schema";
import {
  TRIP_KINDS,
  TRIP_LIMITS,
  type TripGroupKey,
  type TripKind,
  type TripSortKey,
  type TripSource,
  type TripStatusKey,
} from "@shared/trip-explorer/trip-explorer.contract";
import type { Scope } from "../../utils/scope";
import {
  filterConds,
  groupOrderBy,
  groupSpec,
  MONTH_OF_TRAVEL,
  ROW_COLUMNS,
  sortBy,
  sourceFrom,
  src,
  STATUS_ORDER,
  TOTALS_COLUMNS,
  whereOf,
} from "./trip-explorer.sql";
import type {
  SortDir,
  TripBarRaw,
  TripBoardColumnRaw,
  TripCalendarMonthRaw,
  TripGroupRaw,
  TripQuery,
  TripRowRaw,
  TripSummaryRaw,
  TripTotalsRaw,
  TripViewRow,
} from "./trip-explorer.types";

/** Roles that cannot own a deal: a user holding only these is not offered as an agent. */
const NON_DEAL_ROLES: ReadonlySet<string> = new Set(["referral_agent", "social_media_manager"]);

const money = (v: unknown): number => Math.round(Number(v ?? 0) * 100) / 100;
const optMoney = (v: unknown): number | null => (v === null || v === undefined ? null : money(v));

interface RawRow {
  id: string;
  kind: TripKind;
  entity_id: string;
  transaction_id: string;
  client_id: string | null;
  client_name: string;
  title: string;
  reference: string | null;
  destination: string | null;
  status: TripStatusKey;
  travel_date: string | null;
  nights: number | null;
  adults: number;
  children: number;
  infants: number;
  guests: number;
  price: string | null;
  profit: string | null;
  created_at: Date | string;
  agent_id: string | null;
  agent_name: string | null;
  source: TripSource | null;
}

interface RawTotals {
  count: number | string;
  price: string;
  profit: string;
  guests: number | string;
  priced_count: number | string;
}

function mapRow(r: RawRow): TripRowRaw {
  return {
    id: r.id,
    kind: r.kind,
    entityId: r.entity_id,
    transactionId: r.transaction_id,
    clientId: r.client_id,
    clientName: r.client_name,
    title: r.title,
    reference: r.reference,
    destination: r.destination,
    status: r.status,
    travelDate: r.travel_date,
    nights: r.nights,
    adults: Number(r.adults),
    children: Number(r.children),
    infants: Number(r.infants),
    guests: Number(r.guests),
    price: optMoney(r.price),
    profit: optMoney(r.profit),
    createdAt: new Date(r.created_at),
    agentId: r.agent_id,
    agentName: r.agent_name,
    source: r.source,
  };
}

function mapTotals(r: RawTotals | undefined): TripTotalsRaw {
  return r
    ? { count: Number(r.count), price: money(r.price), profit: money(r.profit), guests: Number(r.guests), pricedCount: Number(r.priced_count) }
    : { count: 0, price: 0, profit: 0, guests: 0, pricedCount: 0 };
}

async function rows<T extends object>(query: SQL): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}

/**
 * Reads for the Trip Explorer. Every query is `FROM <the shared source> WHERE <the shared filters>`: scope, formulas and
 * filters are defined once in trip-explorer.sql.ts and only composed here, so the table, the tiles, the groups, the board,
 * the calendar, the charts and the export can never disagree.
 */
export const tripExplorerRepository = {
  /** One page of rows. With a group, rows come group by group in the same order as `summary().groups`. */
  async findRows(
    scope: Scope,
    query: TripQuery,
    order: { sort: TripSortKey; dir: SortDir; groupBy: TripGroupKey },
    page: { offset: number; limit: number },
    opts: { ids?: readonly string[] } = {},
  ): Promise<TripRowRaw[]> {
    const where = whereOf(filterConds(query, { ids: opts.ids }));
    const groupFirst = order.groupBy === "none" ? sql`` : sql`${groupOrderBy(groupSpec(order.groupBy))}, `;
    const result = await rows<RawRow>(sql`
      SELECT ${ROW_COLUMNS} FROM ${sourceFrom(scope)}
      WHERE ${where}
      ORDER BY ${groupFirst}${sortBy(order.sort, order.dir)}
      LIMIT ${page.limit} OFFSET ${page.offset}`);
    return result.map(mapRow);
  },

  /**
   * One page of rows plus the size of the whole filtered set from the same query (COUNT(*) OVER()). `total` is null when
   * the page is empty (nothing to read it from): the caller then counts separately.
   */
  async findPage(
    scope: Scope,
    query: TripQuery,
    order: { sort: TripSortKey; dir: SortDir; groupBy: TripGroupKey },
    page: { offset: number; limit: number },
  ): Promise<{ rows: TripRowRaw[]; total: number | null }> {
    const where = whereOf(filterConds(query));
    const groupFirst = order.groupBy === "none" ? sql`` : sql`${groupOrderBy(groupSpec(order.groupBy))}, `;
    const result = await rows<RawRow & { total_count: number | string }>(sql`
      SELECT ${ROW_COLUMNS}, COUNT(*) OVER()::int AS total_count FROM ${sourceFrom(scope)}
      WHERE ${where}
      ORDER BY ${groupFirst}${sortBy(order.sort, order.dir)}
      LIMIT ${page.limit} OFFSET ${page.offset}`);
    const first = result[0];
    return { rows: result.map(mapRow), total: first ? Number(first.total_count) : null };
  },

  async totals(scope: Scope, query: TripQuery, opts: { ids?: readonly string[]; ignoreKindAndStatuses?: boolean } = {}): Promise<TripTotalsRaw> {
    const [row] = await rows<RawTotals>(sql`
      SELECT ${TOTALS_COLUMNS} FROM ${sourceFrom(scope)}
      WHERE ${whereOf(filterConds(query, opts))}`);
    return mapTotals(row);
  },

  /** Everything the summary needs, over the WHOLE filtered set. */
  async summary(scope: Scope, query: TripQuery, groupBy: TripGroupKey): Promise<TripSummaryRaw> {
    const from = sourceFrom(scope);
    const all = whereOf(filterConds(query));
    const sectionsWhere = whereOf(filterConds(query, { ignoreKindAndStatuses: true }));

    const groupsQuery = async (): Promise<TripGroupRaw[]> => {
      if (groupBy === "none") return [];
      const spec = groupSpec(groupBy);
      const result = await rows<RawTotals & { gkey: string; glabel: string }>(sql`
        SELECT ${spec.key} AS gkey, ${spec.label} AS glabel, ${TOTALS_COLUMNS}
        FROM ${from} WHERE ${all}
        GROUP BY ${sql.join(spec.groupBy, sql`, `)}
        ORDER BY ${groupOrderBy(spec)}`);
      return result.map((r) => ({ key: r.gkey, label: r.glabel, ...mapTotals(r) }));
    };

    // At most two queries at a time, so one summary never holds many pooled connections at once.
    const [sectionRows, totalsRow] = await Promise.all([
      rows<RawTotals & { kind: TripKind }>(sql`
        SELECT ${src("kind")} AS kind, ${TOTALS_COLUMNS} FROM ${from} WHERE ${sectionsWhere} GROUP BY ${src("kind")}`),
      rows<RawTotals>(sql`SELECT ${TOTALS_COLUMNS} FROM ${from} WHERE ${all}`),
    ]);
    const [groups, byStatus] = await Promise.all([
      groupsQuery(),
      rows<{ key: string; value: string }>(sql`
        SELECT ${src("status")} AS key, COUNT(*)::text AS value FROM ${from} WHERE ${all}
        GROUP BY ${src("status")}
        ORDER BY COUNT(*) DESC, array_position(${sql.raw("ARRAY[" + STATUS_ORDER.map((s) => `'${s}'`).join(",") + "]::text[]")}, ${src("status")}) ASC
        LIMIT ${TRIP_LIMITS.chartBars}`),
    ]);
    const [byAgent, byMonth] = await Promise.all([
      rows<{ key: string; label: string; value: string }>(sql`
        SELECT COALESCE(${src("agent_id")}, '') AS key, COALESCE(MAX(${src("agent_name")}), '') AS label, SUM(${src("profit")})::text AS value
        FROM ${from} WHERE ${all} AND ${src("profit")} IS NOT NULL
        GROUP BY ${src("agent_id")}
        ORDER BY SUM(${src("profit")}) DESC, MAX(${src("agent_name")}) ASC, ${src("agent_id")} ASC
        LIMIT ${TRIP_LIMITS.chartBars}`),
      rows<{ key: string; value: string }>(sql`
        SELECT ${MONTH_OF_TRAVEL} AS key, SUM(${src("price")})::text AS value
        FROM ${from} WHERE ${all} AND ${src("travel_date")} IS NOT NULL AND ${src("price")} IS NOT NULL
        GROUP BY ${MONTH_OF_TRAVEL}
        ORDER BY ${MONTH_OF_TRAVEL} ASC
        LIMIT ${TRIP_LIMITS.chartBars}`),
    ]);
    const byDestination = await rows<{ key: string; value: string }>(sql`
        SELECT ${src("destination")} AS key, SUM(${src("price")})::text AS value
        FROM ${from} WHERE ${all} AND ${src("destination")} IS NOT NULL AND ${src("price")} IS NOT NULL
        GROUP BY ${src("destination")}
        ORDER BY SUM(${src("price")}) DESC, ${src("destination")} ASC
        LIMIT ${TRIP_LIMITS.destinationBars}`);

    const sections = Object.fromEntries(
      TRIP_KINDS.map((k) => [k, mapTotals(sectionRows.find((r) => r.kind === k))]),
    ) as Record<TripKind, TripTotalsRaw>;
    const bars = (r: Array<{ key: string; label?: string; value: string }>): TripBarRaw[] =>
      r.map((b) => ({ key: b.key, label: b.label ?? b.key, value: money(b.value) }));

    return {
      sections,
      totals: mapTotals(totalsRow[0]),
      groups,
      countByStatus: byStatus.map((b) => ({ key: b.key, label: b.key, value: Number(b.value) })),
      profitByAgent: bars(byAgent),
      priceByTravelMonth: bars(byMonth),
      priceByDestination: bars(byDestination),
    };
  },

  /**
   * Board columns: per kind (`byKind`) or per stored status. Totals cover every row of the column, the items are its
   * newest `boardItemsPerColumn`.
   */
  async board(scope: Scope, query: TripQuery, byKind: boolean): Promise<TripBoardColumnRaw[]> {
    const from = sourceFrom(scope);
    const where = whereOf(filterConds(query));
    const column = byKind ? src("kind") : src("status");
    const [totalRows, itemRows] = await Promise.all([
      rows<RawTotals & { ckey: string }>(sql`
        SELECT ${column} AS ckey, ${TOTALS_COLUMNS} FROM ${from} WHERE ${where} GROUP BY ${column}`),
      rows<RawRow & { ckey: string }>(sql`
        SELECT t.* FROM (
          SELECT ${ROW_COLUMNS}, ${column} AS ckey,
            ROW_NUMBER() OVER (PARTITION BY ${column} ORDER BY ${src("created_at")} DESC, ${src("id")} ASC) AS rn
          FROM ${from} WHERE ${where}
        ) t
        WHERE t.rn <= ${TRIP_LIMITS.boardItemsPerColumn}
        ORDER BY t.ckey ASC, t.rn ASC`),
    ]);
    const keys = Array.from(new Set([...totalRows.map((r) => r.ckey), ...itemRows.map((r) => r.ckey)]));
    return keys.map((key) => ({
      key,
      ...mapTotals(totalRows.find((r) => r.ckey === key)),
      items: itemRows.filter((r) => r.ckey === key).map(mapRow),
    }));
  },

  /** The given months (yyyy-mm, consecutive): totals per month and the first `calendarItemsPerMonth` rows by travel date. */
  async calendar(scope: Scope, query: TripQuery, firstMonth: string, endExclusiveMonth: string): Promise<TripCalendarMonthRaw[]> {
    const from = sourceFrom(scope);
    const where = whereOf([
      ...filterConds(query),
      sql`${src("travel_date")} >= ${`${firstMonth}-01`}::date`,
      sql`${src("travel_date")} < ${`${endExclusiveMonth}-01`}::date`,
    ]);
    const [totalRows, itemRows] = await Promise.all([
      rows<RawTotals & { month: string }>(sql`
        SELECT ${MONTH_OF_TRAVEL} AS month, ${TOTALS_COLUMNS} FROM ${from} WHERE ${where} GROUP BY ${MONTH_OF_TRAVEL}`),
      rows<RawRow & { month: string }>(sql`
        SELECT t.* FROM (
          SELECT ${ROW_COLUMNS}, ${MONTH_OF_TRAVEL} AS month,
            ROW_NUMBER() OVER (PARTITION BY ${MONTH_OF_TRAVEL} ORDER BY ${src("travel_date")} ASC, ${src("created_at")} DESC, ${src("id")} ASC) AS rn
          FROM ${from} WHERE ${where}
        ) t
        WHERE t.rn <= ${TRIP_LIMITS.calendarItemsPerMonth}
        ORDER BY t.month ASC, t.rn ASC`),
    ]);
    const months = Array.from(new Set([...totalRows.map((r) => r.month), ...itemRows.map((r) => r.month)])).sort();
    return months.map((month) => ({
      month,
      ...mapTotals(totalRows.find((r) => r.month === month)),
      items: itemRows.filter((r) => r.month === month).map(mapRow),
    }));
  },

  /**
   * Users who cannot work deals: their only roles are referral agent and/or social media manager (junction roles and
   * active branch-membership roles, whole organisation; every organisation when `orgId` is null).
   */
  async findNonDealUserIds(orgId: string | null): Promise<string[]> {
    const memberConds = [eq(branchMembers.isActive, true)];
    if (orgId) memberConds.push(eq(branchMembers.orgId, orgId));
    const junctionBase = db.select({ userId: userOrgRoles.userId, role: userOrgRoles.role }).from(userOrgRoles);
    const [junctionRows, memberRows] = await Promise.all([
      orgId ? junctionBase.where(eq(userOrgRoles.orgId, orgId)) : junctionBase,
      db.select({ userId: branchMembers.userId, role: branchMembers.orgRole }).from(branchMembers).where(and(...memberConds)),
    ]);
    const rolesByUser = new Map<string, Set<string>>();
    for (const r of [...junctionRows, ...memberRows]) {
      const set = rolesByUser.get(r.userId) ?? new Set<string>();
      set.add(r.role);
      rolesByUser.set(r.userId, set);
    }
    const ids: string[] = [];
    rolesByUser.forEach((roles, userId) => {
      if (Array.from(roles).every((role) => NON_DEAL_ROLES.has(role))) ids.push(userId);
    });
    return ids;
  },

  /** Destination names present in the caller's scope (no filters), most used first. */
  async destinations(scope: Scope): Promise<string[]> {
    const result = await rows<{ name: string }>(sql`
      SELECT ${src("destination")} AS name FROM ${sourceFrom(scope)}
      WHERE ${src("destination")} IS NOT NULL
      GROUP BY ${src("destination")}
      ORDER BY COUNT(*) DESC, ${src("destination")} ASC`);
    return result.map((r) => r.name);
  },

  // ---- saved views (private to the user, inside their organisation) ----

  async listViews(orgId: string, userId: string): Promise<TripViewRow[]> {
    return db
      .select({ id: tripExplorerViews.id, name: tripExplorerViews.name, filters: tripExplorerViews.filters, createdAt: tripExplorerViews.createdAt })
      .from(tripExplorerViews)
      .where(and(eq(tripExplorerViews.orgId, orgId), eq(tripExplorerViews.userId, userId)))
      .orderBy(asc(tripExplorerViews.createdAt), asc(tripExplorerViews.id));
  },

  async countViews(orgId: string, userId: string): Promise<number> {
    const [row] = await db
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(tripExplorerViews)
      .where(and(eq(tripExplorerViews.orgId, orgId), eq(tripExplorerViews.userId, userId)));
    return row?.n ?? 0;
  },

  async createView(orgId: string, userId: string, name: string, filters: Record<string, unknown>): Promise<TripViewRow> {
    const [row] = await db
      .insert(tripExplorerViews)
      .values({ orgId, userId, name, filters })
      .returning({ id: tripExplorerViews.id, name: tripExplorerViews.name, filters: tripExplorerViews.filters, createdAt: tripExplorerViews.createdAt });
    return row as TripViewRow;
  },

  /** True when a view of the caller's own was removed; somebody else's view (or none) is left alone. */
  async deleteView(orgId: string, userId: string, id: string): Promise<boolean> {
    const removed = await db
      .delete(tripExplorerViews)
      .where(and(eq(tripExplorerViews.id, id), eq(tripExplorerViews.orgId, orgId), eq(tripExplorerViews.userId, userId)))
      .returning({ id: tripExplorerViews.id });
    return removed.length > 0;
  },
};
