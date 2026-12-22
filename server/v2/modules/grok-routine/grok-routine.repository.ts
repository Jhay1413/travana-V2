import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { orgGrokRoutine } from "@shared/schema";
import type { OrgGrokRoutineRow } from "@shared/schema";

export interface GrokRoutineWrite {
  webhookUrl: string | null;
  /** Already encrypt()ed; null leaves "no secret". */
  encryptedSecret: string | null;
  enabled: boolean;
}

export const grokRoutineRepository = {
  async findByOrg(orgId: string): Promise<OrgGrokRoutineRow | null> {
    const [row] = await db.select().from(orgGrokRoutine).where(eq(orgGrokRoutine.orgId, orgId)).limit(1);
    return row ?? null;
  },

  /** Creates or replaces the agency's one routine setup. */
  async upsert(orgId: string, data: GrokRoutineWrite): Promise<OrgGrokRoutineRow> {
    const [row] = await db
      .insert(orgGrokRoutine)
      .values({ orgId, ...data })
      .onConflictDoUpdate({ target: orgGrokRoutine.orgId, set: { ...data, updatedAt: sql`now()` } })
      .returning();
    return row;
  },

  /** Remembers how the last trigger went (status: sent | failed | not_configured; error text without secrets). */
  async recordTrigger(orgId: string, status: string, error: string | null): Promise<void> {
    await db
      .update(orgGrokRoutine)
      .set({ lastTriggeredAt: sql`now()`, lastStatus: status, lastError: error, updatedAt: sql`now()` })
      .where(eq(orgGrokRoutine.orgId, orgId));
  },
};
