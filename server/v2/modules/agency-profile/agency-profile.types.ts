import type { AgencyImageSlot, AgencySettingsSection, AgencyProfileData } from "@shared/agency-profile/agency-profile.contract";
import type { ProfileCompleteness } from "@shared/agency-profile/completeness";

export interface AgencyProfileRow {
  name: string;
  slug: string;
  brandColor: string | null;
  logoUrl: string | null;
  settings: unknown;
}

export interface AgencyProfileWrite {
  columns: Partial<{ name: string; slug: string; brandColor: string | null; logoUrl: string | null }>;
  /** Only the keys to change, per settings section. */
  sections: Partial<Record<AgencySettingsSection, Record<string, string | boolean | null>>>;
}

export type AgencyProfileResponse = AgencyProfileData & { completeness: ProfileCompleteness };

export interface LogoMigrationTarget {
  orgId: string;
  name: string;
  slot: AgencyImageSlot;
}

export interface LogoMigrationSummary {
  organisations: number;
  /** Converted, or (dry run) would be. */
  converted: LogoMigrationTarget[];
  /** Changed by someone else while being converted, so left as it is now. */
  skipped: LogoMigrationTarget[];
  failed: (LogoMigrationTarget & { reason: string })[];
}

export interface AgencyImageUpload {
  url: string;
  width: number;
  height: number;
  warnings: string[];
}
