import { organizationRepository } from "../organization/organization.repository";
import {
  decodeImageDataUrl,
  discardBrandingImage,
  isImageDataUrl,
  prepareImage,
  storeImage,
} from "./agency-profile.images";
import { agencyProfileRepository } from "./agency-profile.repository";
import type { LogoMigrationSummary } from "./agency-profile.types";

function iconOf(settings: unknown): unknown {
  return (settings as { branding?: { iconUrl?: unknown } } | null)?.branding?.iconUrl;
}

/**
 * Moves logos and icons still stored as data: URLs to S3. Without `apply` nothing is uploaded or written:
 * the summary says what would be. Safe to run again: converted values are no longer data: URLs.
 * A value changed while its copy was uploading is left alone and reported as skipped.
 */
export async function migrateOrgLogos({ apply }: { apply: boolean }): Promise<LogoMigrationSummary> {
  const organisations = await organizationRepository.findAll();
  const summary: LogoMigrationSummary = { organisations: organisations.length, converted: [], skipped: [], failed: [] };

  for (const org of organisations) {
    const found: ["logo" | "icon", unknown][] = [["logo", org.logoUrl], ["icon", iconOf(org.settings)]];

    for (const [slot, value] of found) {
      if (!isImageDataUrl(value)) continue;
      const target = { orgId: org.id, name: org.name, slot };
      let uploaded: string | null = null;
      try {
        const bytes = decodeImageDataUrl(value);
        const image = bytes ? await prepareImage(bytes, { allowGif: true }) : null;
        if (!image) {
          summary.failed.push({ ...target, reason: "not a readable image" });
          continue;
        }
        if (apply) {
          uploaded = await storeImage(org.id, slot, image);
          if (!(await agencyProfileRepository.replaceImage(org.id, slot, value, uploaded))) {
            await discardBrandingImage(org.id, uploaded);
            summary.skipped.push(target);
            continue;
          }
        }
        summary.converted.push(target);
      } catch (err) {
        if (uploaded) await discardBrandingImage(org.id, uploaded);
        summary.failed.push({ ...target, reason: err instanceof Error ? err.message : "error" });
      }
    }
  }

  return summary;
}
