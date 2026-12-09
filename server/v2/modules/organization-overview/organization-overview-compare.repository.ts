import { db } from "../../config/database";
import { quote, transaction, clientTable } from "@shared/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { noLiveBookingOnDealCond, notTestDealCond } from "../../utils/live-booking";
import { quoteStatsConds } from "../../utils/quote-conditions";

const quoteActiveCond = sql`(${quote.is_active} IS NULL OR ${quote.is_active} = true)`;

/**
 * Org-overview reads shared with other screens. Spread into
 * `organizationOverviewRepository`, so callers keep using that single object.
 */
export const organizationOverviewCompareRepository = {
  /**
   * Distinct active deals with at least one open quote, per owning agent
   * (transaction.user_id). Same open-quote definition as kpis.openQuotesCount.
   */
  async getOpenDealCounts(orgId: string, branchId?: string, userId?: string): Promise<Map<string, number>> {
    const rows = await db
      .select({
        agentId: transaction.user_id,
        count: sql<number>`COUNT(DISTINCT ${quote.transaction_id})`,
      })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .innerJoin(clientTable, eq(transaction.client_id, clientTable.id))
      .where(
        and(
          isNull(quote.deleted_at),
          quoteActiveCond,
          sql`(${quote.quote_status} IS NULL OR UPPER(${quote.quote_status}::text) NOT IN ('BOOKED', 'BOOKING_CONFIRMED', 'LOST'))`,
          noLiveBookingOnDealCond(),
          ...quoteStatsConds(),
          eq(transaction.is_active, true),
          notTestDealCond(),
          eq(clientTable.orgId, orgId),
          branchId ? eq(transaction.branch_id, branchId) : undefined,
          userId ? eq(transaction.user_id, userId) : undefined,
        ),
      )
      .groupBy(transaction.user_id);

    const byUser = new Map<string, number>();
    for (const r of rows) if (r.agentId) byUser.set(r.agentId, Number(r.count ?? 0));
    return byUser;
  },
};
