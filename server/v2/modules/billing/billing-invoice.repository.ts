import { and, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { db } from "../../config/database";
import { billingInvoice, type BillingInvoiceRow, type InsertBillingInvoiceRow } from "@shared/schema";

/** draft < open < uncollectible < paid / void. A write only lands when its rank is not lower than the stored one. */
function statusRank(status: SQL): SQL {
  return sql`(CASE ${status} WHEN 'draft' THEN 0 WHEN 'open' THEN 1 WHEN 'uncollectible' THEN 2 ELSE 3 END)`;
}

export type BillingInvoiceUpsert = Omit<InsertBillingInvoiceRow, "id" | "createdAt" | "updatedAt">;

export const billingInvoiceRepository = {
  /**
   * Inserts the invoice or refreshes every field of the existing one (matched on the Stripe invoice id). An invoice never
   * moves backwards: a late, stale write cannot turn a paid / void row back into open or draft (see STATUS_RANK).
   */
  async upsert(values: BillingInvoiceUpsert): Promise<BillingInvoiceRow> {
    const { stripeInvoiceId, ...changes } = values;
    const [row] = await db
      .insert(billingInvoice)
      .values(values)
      .onConflictDoUpdate({
        target: billingInvoice.stripeInvoiceId,
        set: { ...changes, updatedAt: new Date() },
        setWhere: sql`${statusRank(sql`excluded.status`)} >= ${statusRank(sql`${billingInvoice.status}`)}`,
      })
      .returning();
    if (row) return row;
    const existing = await billingInvoiceRepository.findByStripeInvoiceId(stripeInvoiceId);
    if (!existing) throw new Error(`billing_invoice ${stripeInvoiceId} missing after upsert`);
    return existing;
  },

  /** One calendar year of the agency's invoices (by issue date, drafts without one excluded), newest first. */
  async listByOrgAndYear(orgId: string, year: number): Promise<BillingInvoiceRow[]> {
    return db
      .select()
      .from(billingInvoice)
      .where(and(eq(billingInvoice.orgId, orgId), gte(billingInvoice.issuedAt, new Date(Date.UTC(year, 0, 1))), lt(billingInvoice.issuedAt, new Date(Date.UTC(year + 1, 0, 1)))))
      .orderBy(desc(billingInvoice.issuedAt));
  },

  /** The newest invoices of one agency (by issue date, drafts without one last), for the Super Admin's panel. */
  async listRecentByOrg(orgId: string, limit: number): Promise<BillingInvoiceRow[]> {
    return db
      .select()
      .from(billingInvoice)
      .where(eq(billingInvoice.orgId, orgId))
      .orderBy(sql`${billingInvoice.issuedAt} desc nulls last`, desc(billingInvoice.createdAt))
      .limit(limit);
  },

  /**
   * What the agency was billed in one calendar year (by issue date): the sum and number of PAID invoices, and how many
   * are still open or uncollectible. Drafts and void invoices count for nothing.
   */
  async summarizeYear(orgId: string, year: number): Promise<{ paidCents: number; paidCount: number; unpaidCount: number }> {
    const [row] = await db
      .select({
        paidCents: sql<number>`coalesce(sum(${billingInvoice.totalCents}) filter (where ${billingInvoice.status} = 'paid'), 0)::int`,
        paidCount: sql<number>`count(*) filter (where ${billingInvoice.status} = 'paid')::int`,
        unpaidCount: sql<number>`count(*) filter (where ${billingInvoice.status} in ('open', 'uncollectible'))::int`,
      })
      .from(billingInvoice)
      .where(and(eq(billingInvoice.orgId, orgId), gte(billingInvoice.issuedAt, new Date(Date.UTC(year, 0, 1))), lt(billingInvoice.issuedAt, new Date(Date.UTC(year + 1, 0, 1)))));
    return { paidCents: row?.paidCents ?? 0, paidCount: row?.paidCount ?? 0, unpaidCount: row?.unpaidCount ?? 0 };
  },

  /** The calendar years (UTC, newest first) in which the agency has an issued invoice. */
  async listIssuedYears(orgId: string): Promise<number[]> {
    const rows = await db
      .selectDistinct({ year: sql<number>`extract(year from ${billingInvoice.issuedAt} at time zone 'UTC')::int` })
      .from(billingInvoice)
      .where(and(eq(billingInvoice.orgId, orgId), sql`${billingInvoice.issuedAt} is not null`));
    return rows.map((r) => r.year).sort((a, b) => b - a);
  },

  /** Ownership check for any invoice id that comes from the client: only the agency's own rows match. */
  async findByOrgAndId(orgId: string, id: string): Promise<BillingInvoiceRow | null> {
    const [row] = await db
      .select()
      .from(billingInvoice)
      .where(and(eq(billingInvoice.orgId, orgId), eq(billingInvoice.id, id)))
      .limit(1);
    return row ?? null;
  },

  async findByStripeInvoiceId(stripeInvoiceId: string): Promise<BillingInvoiceRow | null> {
    const [row] = await db.select().from(billingInvoice).where(eq(billingInvoice.stripeInvoiceId, stripeInvoiceId)).limit(1);
    return row ?? null;
  },
};
