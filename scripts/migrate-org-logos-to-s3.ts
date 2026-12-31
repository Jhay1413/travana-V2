/**
 * Moves agency logos and icons still stored as data:image/... URLs (organization.logo_url and
 * settings.branding.iconUrl) to S3 under org-branding/<orgId>/, and saves the proxy URL instead.
 * SVGs are converted to PNG. Safe to run again.
 *
 * Usage:
 *   npm run db:migrate-org-logos               # dry run: lists what would change, writes nothing
 *   npm run db:migrate-org-logos -- --apply    # upload and write
 */
import { pool } from "../server/v2/config/database";
import { migrateOrgLogos } from "../server/v2/modules/agency-profile/agency-profile-logo-migration.service";

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const { organisations, converted, skipped, failed } = await migrateOrgLogos({ apply });

  for (const item of converted) console.log(`  ${apply ? "converted" : "would convert"}: ${item.name} (${item.orgId}) ${item.slot}`);
  for (const item of skipped) console.log(`  skipped (changed while converting): ${item.name} (${item.orgId}) ${item.slot}`);
  for (const item of failed) console.log(`  FAILED: ${item.name} (${item.orgId}) ${item.slot}: ${item.reason}`);
  console.log(
    `\n${apply ? "Applied" : "Dry run"}: ${organisations} organisations, ${converted.length} image(s) ${apply ? "converted" : "to convert"}, ${skipped.length} skipped because changed, ${failed.length} failed.`,
  );
  if (!apply && converted.length > 0) console.log("Nothing was written. Run again with -- --apply.");
  if (failed.length > 0) process.exitCode = 1;
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
