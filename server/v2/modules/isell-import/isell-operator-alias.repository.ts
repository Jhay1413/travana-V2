import { and, asc, eq } from "drizzle-orm";
import { isellOperatorAliases, tour_operator, type IsellOperatorAliasRow } from "@shared/schema";
import { db } from "../../config/database";

// Remembered iSell operators: one row per agency and normalised supplier name. Database access only.

export interface AliasWithOperator extends IsellOperatorAliasRow {
  operatorName: string;
}

export const isellOperatorAliasRepository = {
  async findByKey(orgId: string, supplierKey: string): Promise<IsellOperatorAliasRow | null> {
    const [row] = await db.select().from(isellOperatorAliases).where(and(eq(isellOperatorAliases.orgId, orgId), eq(isellOperatorAliases.supplierKey, supplierKey))).limit(1);
    return row ?? null;
  },

  /** One row per (agency, key): a second pick for the same supplier replaces the operator. */
  async upsert(input: { orgId: string; supplierKey: string; supplierText: string; tourOperatorId: string; createdBy: string | null; now: Date }): Promise<IsellOperatorAliasRow> {
    const [row] = await db
      .insert(isellOperatorAliases)
      .values({ orgId: input.orgId, supplierKey: input.supplierKey, supplierText: input.supplierText, tourOperatorId: input.tourOperatorId, createdBy: input.createdBy, createdAt: input.now, updatedAt: input.now })
      .onConflictDoUpdate({
        target: [isellOperatorAliases.orgId, isellOperatorAliases.supplierKey],
        set: { supplierText: input.supplierText, tourOperatorId: input.tourOperatorId, createdBy: input.createdBy, updatedAt: input.now },
      })
      .returning();
    return row;
  },

  async list(orgId: string): Promise<AliasWithOperator[]> {
    const rows = await db
      .select({ alias: isellOperatorAliases, operatorName: tour_operator.name })
      .from(isellOperatorAliases)
      .innerJoin(tour_operator, eq(tour_operator.id, isellOperatorAliases.tourOperatorId))
      .where(eq(isellOperatorAliases.orgId, orgId))
      .orderBy(asc(isellOperatorAliases.supplierText));
    return rows.map((r) => ({ ...r.alias, operatorName: r.operatorName }));
  },

  /** Deletes the row only when it belongs to this agency; returns it (null when there was none). */
  async remove(orgId: string, id: string): Promise<IsellOperatorAliasRow | null> {
    const [row] = await db.delete(isellOperatorAliases).where(and(eq(isellOperatorAliases.orgId, orgId), eq(isellOperatorAliases.id, id))).returning();
    return row ?? null;
  },
};
