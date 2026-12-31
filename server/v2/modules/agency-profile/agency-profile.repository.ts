import { and, eq, sql } from "drizzle-orm";
import { organization } from "@shared/schema";
import { AGENCY_SETTINGS_SECTIONS } from "@shared/agency-profile/agency-profile.contract";
import { db } from "../../config/database";
import type { AgencyProfileRow, AgencyProfileWrite } from "./agency-profile.types";

export const agencyProfileRepository = {
  async findByOrgId(orgId: string): Promise<AgencyProfileRow | null> {
    const [row] = await db
      .select({
        name: organization.name,
        slug: organization.slug,
        brandColor: organization.brandColor,
        logoUrl: organization.logoUrl,
        settings: organization.settings,
      })
      .from(organization)
      .where(eq(organization.id, orgId))
      .limit(1);
    return row ?? null;
  },

  /**
   * Swaps a logo or icon for its uploaded copy, only while the stored value is still `from`.
   * False when it was changed in the meantime.
   */
  async replaceImage(orgId: string, slot: "logo" | "icon", from: string, to: string): Promise<boolean> {
    const change =
      slot === "logo"
        ? { set: { logoUrl: to }, unchanged: eq(organization.logoUrl, from) }
        : {
            set: { settings: sql`jsonb_set(${organization.settings}, '{branding,iconUrl}', to_jsonb(${to}::text))` },
            unchanged: sql`${organization.settings} -> 'branding' ->> 'iconUrl' = ${from}`,
          };
    const rows = await db
      .update(organization)
      .set(change.set)
      .where(and(eq(organization.id, orgId), change.unchanged))
      .returning({ id: organization.id });
    return rows.length > 0;
  },

  /**
   * Writes the columns and merges each settings section key by key (jsonb ||), all in one
   * transaction, so other sections and keys (billing, onboarding, messaging...) are untouched.
   */
  async save(orgId: string, write: AgencyProfileWrite): Promise<void> {
    await db.transaction(async (tx) => {
      if (Object.keys(write.columns).length > 0) {
        await tx.update(organization).set(write.columns).where(eq(organization.id, orgId));
      }
      for (const section of AGENCY_SETTINGS_SECTIONS) {
        const patch = write.sections[section];
        if (!patch || Object.keys(patch).length === 0) continue;
        await tx
          .update(organization)
          .set({
            settings: sql`coalesce(${organization.settings}, '{}'::jsonb) || jsonb_build_object(${section}::text, (CASE WHEN jsonb_typeof(${organization.settings} -> ${section}::text) = 'object' THEN ${organization.settings} -> ${section}::text ELSE '{}'::jsonb END) || ${JSON.stringify(patch)}::jsonb)`,
          })
          .where(eq(organization.id, orgId));
      }
    });
  },
};
