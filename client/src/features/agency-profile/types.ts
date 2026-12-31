import type { AgencyProfileData } from "@shared/agency-profile/agency-profile.contract";
import type { ProfileCompleteness } from "@shared/agency-profile/completeness";

/** GET and PATCH /api/v2/agency-profile. */
export type AgencyProfileView = AgencyProfileData & { completeness: ProfileCompleteness };

/** POST /api/v2/agency-profile/images/:slot. Uploading does not save the profile. */
export interface UploadedBrandImage {
  url: string;
  width: number;
  height: number;
  warnings: string[];
}

export type ProfileTabId = "brand" | "details" | "contact" | "places" | "legal";

export interface StatusMessage {
  kind: "ok" | "warn";
  text: string;
}
