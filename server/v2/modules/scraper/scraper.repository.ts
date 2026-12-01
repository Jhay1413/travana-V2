import { and, eq, sql } from 'drizzle-orm';
import { db } from '../../config/database';
import {
  supplier_scraper,
  supplier_spec_archive,
  type InsertSupplierScraper,
  type SupplierScraper,
  type SupplierSpecArchive,
} from '@shared/schema';

// Data access for supplier scraper configs. PLATFORM-WIDE: a spec describes how
// to read a portal's pages, which is the same for every agency, so nothing here
// is scoped by organisation. Credentials are stored already-encrypted by the
// service — this layer never encrypts/decrypts.
export const scraperRepository = {
  async findAll(): Promise<SupplierScraper[]> {
    return db.select().from(supplier_scraper);
  },

  async findAllActive(): Promise<SupplierScraper[]> {
    return db.select().from(supplier_scraper).where(eq(supplier_scraper.is_active, true));
  },

  async findById(id: string): Promise<SupplierScraper | null> {
    const [row] = await db.select().from(supplier_scraper).where(eq(supplier_scraper.id, id));
    return row || null;
  },

  async findBySupplierKey(supplierKey: string): Promise<SupplierScraper | null> {
    const [row] = await db
      .select()
      .from(supplier_scraper)
      .where(eq(supplier_scraper.supplier_key, supplierKey));
    return row || null;
  },

  async create(data: InsertSupplierScraper): Promise<SupplierScraper> {
    const [row] = await db.insert(supplier_scraper).values(data).returning();
    return row;
  },

  async update(id: string, data: Partial<InsertSupplierScraper>): Promise<SupplierScraper | null> {
    const [row] = await db
      .update(supplier_scraper)
      .set({ ...data, updated_at: new Date() })
      .where(eq(supplier_scraper.id, id))
      .returning();
    return row || null;
  },

  // Atomic top-level merge of `patch` into the stored config JSONB. Unlike
  // update({ config }), this never writes back a stale snapshot, so keys saved
  // concurrently by someone else (e.g. field picks) survive.
  async mergeConfig(id: string, patch: Record<string, unknown>): Promise<SupplierScraper | null> {
    const [row] = await db
      .update(supplier_scraper)
      .set({
        config: sql`COALESCE(${supplier_scraper.config}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`,
        updated_at: new Date(),
      })
      .where(eq(supplier_scraper.id, id))
      .returning();
    return row || null;
  },

  // Writes ONLY config.repairCandidates / repairedFields / aiEmpty (ONE UPDATE; the new value is computed
  // from the row as locked at write time), so a concurrent write to config.extraction survives.
  // `entries` maps field -> its full candidate list and replaces just those fields.
  // A missing repairCandidates key is created. updated_at is deliberately NOT bumped: this is
  // background bookkeeping, not an admin edit, and must not look like one in the admin list.
  async upsertRepairCandidates(
    id: string,
    entries: Record<string, unknown[]>,
    repaired?: { set: Record<string, unknown>; drop: string[] },
    aiEmpty?: { set: Record<string, unknown>; drop: string[] },
  ): Promise<void> {
    const cfg = supplier_scraper.config;
    let expr = sql`COALESCE(${cfg}, '{}'::jsonb)`;
    if (Object.keys(entries).length > 0) {
      expr = sql`jsonb_set(${expr}, '{repairCandidates}', COALESCE(${cfg}->'repairCandidates', '{}'::jsonb) || ${JSON.stringify(entries)}::jsonb, true)`;
    }
    if (repaired && (Object.keys(repaired.set).length > 0 || repaired.drop.length > 0)) {
      // Monitoring counters of auto-promoted rules: drop stale fields, then overlay updated ones.
      expr = sql`jsonb_set(${expr}, '{repairedFields}', (COALESCE(${cfg}->'repairedFields', '{}'::jsonb) - ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(repaired.drop)}::jsonb))) || ${JSON.stringify(repaired.set)}::jsonb, true)`;
    }
    if (aiEmpty && (Object.keys(aiEmpty.set).length > 0 || aiEmpty.drop.length > 0)) {
      // AI-empty streaks: drop the fields whose streak ended, then overlay the updated ones.
      expr = sql`jsonb_set(${expr}, '{aiEmpty}', (COALESCE(${cfg}->'aiEmpty', '{}'::jsonb) - ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(aiEmpty.drop)}::jsonb))) || ${JSON.stringify(aiEmpty.set)}::jsonb, true)`;
    }
    await db.update(supplier_scraper).set({ config: expr }).where(eq(supplier_scraper.id, id));
  },

  // Auto-promotion of a repair candidate. ONE guarded UPDATE: it jsonb_sets only
  // config.extraction.fields.<field>, records config.repairedFields.<field>, removes
  // config.repairCandidates.<field> and flags specNeedsReview. The WHERE requires the live
  // rule to still equal `previousRule` (jsonb equality; SQL NULL when there was none), so a
  // concurrent change to that field means 0 rows: returns false ("lost the race"). Nothing
  // else under extraction (wait, constants, sections, other fields) is touched. `field` is
  // bound as a parameter and must come from the repairable set (checked by the caller).
  // A config with no `extraction.fields` OBJECT makes promotion a deliberate no-op (the
  // jsonb_typeof guard below): there is no spec to repair, and jsonb_set would not create the
  // missing parents. The new rule starts ON PROBATION (shadow-verified against the AI).
  // asBackup: the live rule is a hand-picked one that must NOT change. Only
  // extraction.fields.<field>.backup is set (every other key of the pick is untouched), the guard is that the
  // live rule still equals `livePick`, and the entry is stored with asBackup: true and previousRule null.
  async promoteRepairedRule(
    id: string,
    args: { field: string; rule: unknown; previousRule: unknown | null; promotedAt: string; asBackup?: boolean; livePick?: unknown },
  ): Promise<boolean> {
    const cfg = supplier_scraper.config;
    const entry = {
      promotedAt: args.promotedAt,
      failures: 0,
      successes: 0,
      previousRule: args.asBackup ? null : (args.previousRule ?? null),
      ...(args.asBackup ? { asBackup: true } : {}),
      failurePages: [],
      failureOrgs: [],
      probation: true,
      agreements: 0,
      agreementPages: [],
      shadowRuns: 0,
    };
    const guardRule = args.asBackup ? args.livePick : args.previousRule;
    const previousJson = guardRule == null ? null : JSON.stringify(guardRule);
    const path = args.asBackup ? sql`ARRAY['extraction','fields',${args.field},'backup']::text[]` : sql`ARRAY['extraction','fields',${args.field}]::text[]`;
    const next = sql`jsonb_set(jsonb_set(jsonb_set(jsonb_set(COALESCE(${cfg}, '{}'::jsonb), ${path}, ${JSON.stringify(args.rule)}::jsonb, true), '{repairedFields}', COALESCE(${cfg}->'repairedFields', '{}'::jsonb) || ${JSON.stringify({ [args.field]: entry })}::jsonb, true), '{repairCandidates}', COALESCE(${cfg}->'repairCandidates', '{}'::jsonb) - ${args.field}::text, true), '{specNeedsReview}', 'true'::jsonb, true)`;
    const rows = await db
      .update(supplier_scraper)
      .set({ config: next, updated_at: new Date() })
      .where(
        and(
          eq(supplier_scraper.id, id),
          sql`jsonb_typeof(${cfg}->'extraction'->'fields') = 'object'`,
          sql`(${cfg}->'extraction'->'fields'->${args.field}::text) IS NOT DISTINCT FROM ${previousJson}::jsonb`,
        ),
      )
      .returning({ id: supplier_scraper.id });
    return rows.length > 0;
  },

  // Automatic rollback of a promoted rule. Guarded the same way: only when the live rule is
  // still the ai-repaired rule being rolled back. Restores previousRule (or removes the field
  // rule when there was none), deletes repairedFields.<field> and flags specNeedsReview. The
  // caller-computed rejection list / rollback history for the field (max 5 hashes each) are
  // written only when given: a rollback that does not reject leaves repairRejected untouched.
  // asBackup: only extraction.fields.<field>.backup is removed; the picked rule itself is never touched.
  async rollbackRepairedRule(
    id: string,
    args: { field: string; liveRule: unknown; previousRule: unknown | null; rejections?: unknown[]; rollbacks?: unknown[]; asBackup?: boolean },
  ): Promise<boolean> {
    const cfg = supplier_scraper.config;
    const path = sql`ARRAY['extraction','fields',${args.field}]::text[]`;
    const base = sql`COALESCE(${cfg}, '{}'::jsonb)`;
    const restored = args.asBackup
      ? sql`(${base} #- ARRAY['extraction','fields',${args.field},'backup']::text[])`
      : args.previousRule == null
        ? sql`(${base} #- ${path})`
        : sql`jsonb_set(${base}, ${path}, ${JSON.stringify(args.previousRule)}::jsonb, true)`;
    let next = sql`jsonb_set(${restored}, '{repairedFields}', COALESCE(${cfg}->'repairedFields', '{}'::jsonb) - ${args.field}::text, true)`;
    if (args.rejections) {
      next = sql`jsonb_set(${next}, '{repairRejected}', COALESCE(${cfg}->'repairRejected', '{}'::jsonb) || ${JSON.stringify({ [args.field]: args.rejections })}::jsonb, true)`;
    }
    if (args.rollbacks) {
      next = sql`jsonb_set(${next}, '{repairRollbacks}', COALESCE(${cfg}->'repairRollbacks', '{}'::jsonb) || ${JSON.stringify({ [args.field]: args.rollbacks })}::jsonb, true)`;
    }
    next = sql`jsonb_set(${next}, '{specNeedsReview}', 'true'::jsonb, true)`;
    const rows = await db
      .update(supplier_scraper)
      .set({ config: next, updated_at: new Date() })
      .where(
        and(
          eq(supplier_scraper.id, id),
          sql`jsonb_typeof(${cfg}->'extraction'->'fields') = 'object'`,
          sql`(${cfg}->'extraction'->'fields'->${args.field}::text) = ${JSON.stringify(args.liveRule)}::jsonb`,
        ),
      )
      .returning({ id: supplier_scraper.id });
    return rows.length > 0;
  },

  async remove(id: string): Promise<void> {
    await db.delete(supplier_scraper).where(eq(supplier_scraper.id, id));
  },

  // ── Spec archive ──────────────────────────────────────────────────────────
  // Reviewed specs live outside supplier_scraper so deleting a supplier can't
  // destroy them. Keyed by host so a portal recreated under a different
  // supplier_key still finds its spec.
  //
  // 42P01 = undefined_table: the archive migration hasn't been applied. The
  // archive is an enhancement, not a dependency — an un-migrated deployment
  // should still import and delete suppliers, just without spec protection.
  // Any other error is a real fault and propagates.

  async findArchivedSpec(hostIncludes: string): Promise<SupplierSpecArchive | null> {
    if (!hostIncludes) return null;
    try {
      const [row] = await db
        .select()
        .from(supplier_spec_archive)
        .where(eq(supplier_spec_archive.host_includes, hostIncludes));
      return row || null;
    } catch (err) {
      if ((err as { code?: string })?.code === '42P01') return null;
      throw err;
    }
  },

  async archiveSpec(data: {
    hostIncludes: string;
    supplierKey: string;
    extraction: unknown;
    approved: boolean;
  }): Promise<void> {
    if (!data.hostIncludes || !data.extraction) return;
    try {
      await db
        .insert(supplier_spec_archive)
        .values({
          host_includes: data.hostIncludes,
          supplier_key: data.supplierKey,
          extraction: data.extraction,
          approved: data.approved,
        })
        .onConflictDoUpdate({
          target: supplier_spec_archive.host_includes,
          set: {
            supplier_key: data.supplierKey,
            extraction: data.extraction,
            approved: data.approved,
            archived_at: new Date(),
          },
        });
    } catch (err) {
      if ((err as { code?: string })?.code !== '42P01') throw err;
    }
  },
};
