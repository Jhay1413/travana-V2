import { db } from "../../config/database";
import { orgUsageAlertSettings, type OrgUsageAlertSettings } from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import type { UsageAlertSettings } from "@shared/usage/usage.contract";

// One usage-alert settings row per org (org_usage_alert_settings); no row = both emails on.
export const usageAlertSettingsRepository = {
  async find(orgId: string): Promise<OrgUsageAlertSettings | null> {
    if (!orgId) return null;
    const [row] = await db.select().from(orgUsageAlertSettings).where(eq(orgUsageAlertSettings.orgId, orgId)).limit(1);
    return row ?? null;
  },

  /** The saved rows for these orgs, in one query. An org with no row is simply absent. */
  async findByOrgIds(orgIds: string[]): Promise<OrgUsageAlertSettings[]> {
    if (orgIds.length === 0) return [];
    return db.select().from(orgUsageAlertSettings).where(inArray(orgUsageAlertSettings.orgId, orgIds));
  },

  async upsert(orgId: string, settings: UsageAlertSettings, updatedBy: string | null): Promise<OrgUsageAlertSettings> {
    const values = { emailAt80: settings.emailAt80, emailWhenOver: settings.emailWhenOver, updatedBy };
    const [row] = await db
      .insert(orgUsageAlertSettings)
      .values({ orgId, ...values })
      .onConflictDoUpdate({ target: orgUsageAlertSettings.orgId, set: { ...values, updatedAt: new Date() } })
      .returning();
    return row;
  },
};
