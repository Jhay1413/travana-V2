/**
 * Seed the platform-wide supplier scraper configs.
 *
 * Source of truth: scripts/seed-data/supplier-scrapers.ts — deepLink patterns
 * and extraction specs exported from a working database. These describe how to
 * READ each portal, which is the same everywhere, so the table is NOT org-scoped
 * and one seed serves the whole platform.
 *
 * Credentials are never seeded. Trade-portal logins belong to a specific agency
 * and must not travel between environments; the capture flow doesn't use them.
 *
 * Idempotent. A supplier_key that already exists is SKIPPED by default, so
 * re-running never clobbers a spec someone has fixed by hand. Pass --overwrite
 * to replace existing configs with the seed's.
 *
 * Usage:
 *   npm run db:seed-supplier-scrapers                # insert missing only
 *   npm run db:seed-supplier-scrapers -- --overwrite # replace existing too
 *   npm run db:seed-supplier-scrapers -- --dry-run   # show the plan, write nothing
 *   npm run db:seed-supplier-scrapers -- --only=tui-cruise   # touch only the named supplier(s), comma-separated
 *
 * To refresh the seed data from a database you've curated:
 *   select supplier_key, supplier_name, adapter_type, is_active, config
 *     from supplier_scraper order by supplier_key;
 * then write those rows into scripts/seed-data/supplier-scrapers.ts.
 */
import { eq } from "drizzle-orm";
import { db, warmPool } from "../server/v2/config/database";
import { supplier_scraper } from "../shared/schema";
import { supplierScraperSeed } from "./seed-data/supplier-scrapers";

const OVERWRITE = process.argv.includes("--overwrite");
const DRY_RUN = process.argv.includes("--dry-run");
// --only=key[,key]: every other seed entry is left completely alone (not
// inserted, not overwritten), so one new supplier can be added on its own.
const ONLY_ARG = process.argv.find((a) => a.startsWith("--only="));
const ONLY = ONLY_ARG
  ? new Set(
      ONLY_ARG.slice("--only=".length)
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
    )
  : null;

async function main() {
  if (ONLY) {
    const known = new Set(supplierScraperSeed.map((s) => s.supplierKey));
    const unknown = [...ONLY].filter((k) => !known.has(k));
    if (ONLY.size === 0 || unknown.length > 0) {
      console.error(
        ONLY.size === 0
          ? "--only needs at least one supplier key"
          : `--only names suppliers that are not in the seed file: ${unknown.join(", ")}`,
      );
      process.exit(1);
    }
  }
  // Land one connection on a reachable pooler IP first (see database.ts) so a
  // single stalled connect doesn't fail the whole run.
  await warmPool(1);
  const existing = await db
    .select({ id: supplier_scraper.id, supplier_key: supplier_scraper.supplier_key })
    .from(supplier_scraper);
  const byKey = new Map(existing.map((r) => [r.supplier_key, r.id]));

  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  for (const s of supplierScraperSeed) {
    if (ONLY && !ONLY.has(s.supplierKey)) continue;
    const rules = Object.keys((s.config as { extraction?: { fields?: object } })?.extraction?.fields ?? {}).length;
    const current = byKey.get(s.supplierKey);

    if (current && !OVERWRITE) {
      console.log(`  skip     ${s.supplierKey.padEnd(16)} already present`);
      skipped++;
      continue;
    }

    if (current) {
      console.log(`  overwrite ${s.supplierKey.padEnd(15)} ${rules} field rules`);
      if (!DRY_RUN) {
        await db
          .update(supplier_scraper)
          .set({
            supplier_name: s.supplierName,
            adapter_type: s.adapterType,
            is_active: s.isActive,
            config: s.config,
            updated_at: new Date(),
          })
          .where(eq(supplier_scraper.id, current));
      }
      updated++;
      continue;
    }

    console.log(`  insert   ${s.supplierKey.padEnd(16)} ${rules} field rules`);
    if (!DRY_RUN) {
      await db.insert(supplier_scraper).values({
        supplier_key: s.supplierKey,
        supplier_name: s.supplierName,
        adapter_type: s.adapterType,
        is_active: s.isActive,
        config: s.config,
        // No credentials, by design — see the header.
        encrypted_credentials: null,
      });
    }
    inserted++;
  }

  console.log(
    `\n${DRY_RUN ? "[dry run] " : ""}${inserted} inserted, ${updated} overwritten, ${skipped} skipped.`,
  );
  if (skipped > 0 && !OVERWRITE) {
    console.log("Re-run with --overwrite to replace the existing configs.");
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
