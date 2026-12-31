import { db } from "../../config/database";
import { usageAlertSent } from "@shared/schema";
import { and, eq } from "drizzle-orm";
import type { UsageAlertClaim } from "./usage.types";

// usage_alert_sent: one row per (org, metric, month, kind), so each alert email is sent once.
export const usageAlertRepository = {
  /** True only for the caller whose insert created the row; false when it was already claimed. */
  async claim(claim: UsageAlertClaim): Promise<boolean> {
    if (!claim.orgId) return false;
    const rows = await db
      .insert(usageAlertSent)
      .values(claim)
      .onConflictDoNothing({ target: [usageAlertSent.orgId, usageAlertSent.metric, usageAlertSent.periodStart, usageAlertSent.kind] })
      .returning({ id: usageAlertSent.id });
    return rows.length > 0;
  },

  /** Gives a claim back (the email could not be sent), so a later run tries again. */
  async release({ orgId, metric, periodStart, kind }: UsageAlertClaim): Promise<void> {
    if (!orgId) return;
    await db
      .delete(usageAlertSent)
      .where(
        and(
          eq(usageAlertSent.orgId, orgId),
          eq(usageAlertSent.metric, metric),
          eq(usageAlertSent.periodStart, periodStart),
          eq(usageAlertSent.kind, kind),
        ),
      );
  },
};
