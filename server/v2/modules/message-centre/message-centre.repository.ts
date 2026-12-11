import { and, eq } from "drizzle-orm";
import { db } from "../../config/database";
import { sendsevenMessageUsage } from "@shared/schema";

export const messageCentreRepository = {
  /** Messages sent through SendSeven for the agency in the month starting `periodStart` (YYYY-MM-DD); 0 when no row. */
  async sentCountForPeriod(orgId: string, periodStart: string): Promise<number> {
    const [row] = await db
      .select({ sentCount: sendsevenMessageUsage.sentCount })
      .from(sendsevenMessageUsage)
      .where(and(eq(sendsevenMessageUsage.orgId, orgId), eq(sendsevenMessageUsage.periodStart, periodStart)))
      .limit(1);
    return row?.sentCount ?? 0;
  },
};
