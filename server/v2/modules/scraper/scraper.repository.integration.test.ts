import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../config/database";
import { supplier_scraper } from "@shared/schema";
import { truncateAll } from "../../test/factories";
import { scraperRepository } from "./scraper.repository";

// Real-Postgres check of upsertRepairCandidates: a jsonb_set write that touches ONLY
// config.repairCandidates. Written to the repo's integration conventions; run with
// `npm run test:integration` against the disposable test database.

const candidate = (regex: string) => ({
  rule: { from: "text", regex, group: 1, origin: "ai-repaired" },
  strategy: "label-anchored",
  confirmations: 1,
  misses: 0,
  captureKeys: ["c1"],
  orgKeys: ["o1"],
  firstSeenAt: "2028-01-01T00:00:00.000Z",
  lastSeenAt: "2028-01-01T00:00:00.000Z",
});

async function makeScraper(config: Record<string, unknown>): Promise<string> {
  const [row] = await db
    .insert(supplier_scraper)
    .values({ supplier_key: `acme-${Math.random().toString(36).slice(2, 8)}`, supplier_name: "Acme", adapter_type: "dom", config })
    .returning();
  return row.id;
}

async function configOf(id: string): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(supplier_scraper).where(eq(supplier_scraper.id, id));
  return row.config as Record<string, unknown>;
}

describe("scraperRepository.upsertRepairCandidates", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  it("creates the repairCandidates key when it does not exist and leaves the rest of config alone", async () => {
    const id = await makeScraper({ extraction: { version: 1, fields: { sales_price: { regex: "(x)" } } }, captureOnly: true });
    await scraperRepository.upsertRepairCandidates(id, { accommodation: [candidate("A (.+)")] });
    const config = await configOf(id);
    expect(config.captureOnly).toBe(true);
    expect(config.extraction).toEqual({ version: 1, fields: { sales_price: { regex: "(x)" } } });
    expect((config.repairCandidates as Record<string, unknown[]>).accommodation).toHaveLength(1);
  });

  it("copes with a null config", async () => {
    const [row] = await db
      .insert(supplier_scraper)
      .values({ supplier_key: `null-config-${Math.random().toString(36).slice(2, 8)}`, supplier_name: "Null", adapter_type: "dom", config: null as never })
      .returning();
    await scraperRepository.upsertRepairCandidates(row.id, { resort: [candidate("R (.+)")] });
    expect(Object.keys((await configOf(row.id)).repairCandidates as object)).toEqual(["resort"]);
  });

  it("replaces only the fields it is given and keeps other fields' candidates", async () => {
    const id = await makeScraper({ repairCandidates: { resort: [candidate("R (.+)")], accommodation: [candidate("old")] } });
    await scraperRepository.upsertRepairCandidates(id, { accommodation: [candidate("new")] });
    const stored = (await configOf(id)).repairCandidates as Record<string, { rule: { regex: string } }[]>;
    expect(stored.resort[0].rule.regex).toBe("R (.+)");
    expect(stored.accommodation.map((c) => c.rule.regex)).toEqual(["new"]);
  });

  it("writes several fields in one call", async () => {
    const id = await makeScraper({});
    await scraperRepository.upsertRepairCandidates(id, { resort: [candidate("a")], country: [candidate("b")] });
    expect(Object.keys((await configOf(id)).repairCandidates as object).sort()).toEqual(["country", "resort"]);
  });

  it("does not clobber a concurrent write to config.extraction (merge-safe shape)", async () => {
    const id = await makeScraper({ extraction: { version: 1, fields: {} } });
    const nextExtraction = { version: 1, fields: { resort: { regex: "(new)" } } };
    await Promise.all([
      scraperRepository.upsertRepairCandidates(id, { accommodation: [candidate("A (.+)")] }),
      scraperRepository.mergeConfig(id, { extraction: nextExtraction }),
    ]);
    const config = await configOf(id);
    expect(config.extraction).toEqual(nextExtraction);
    expect((config.repairCandidates as Record<string, unknown[]>).accommodation).toHaveLength(1);
  });
});

// ─── Guarded promotion / rollback (record -> live -> back) ───────────────────
describe("scraperRepository.promoteRepairedRule / rollbackRepairedRule", () => {
  const OLD = { from: "text", group: 1, regex: "OLD (.+)" };
  const NEW = { from: "text", group: 1, regex: "Resort (.+)", origin: "ai-repaired", strategy: "label-anchored" };
  const baseConfig = (fields: Record<string, unknown>) => ({
    extraction: { version: 1, wait: { textMatches: "Total" }, constants: { tour_operator: "Acme" }, fields, flightsSection: { startLabel: "Flights" } },
    repairCandidates: { resort: [candidate("x")], country: [candidate("y")] },
  });

  beforeEach(async () => {
    await truncateAll();
  });

  it("promotes, touching only that field, recording repairedFields, dropping that field's candidates and flagging review", async () => {
    const id = await makeScraper(baseConfig({ resort: OLD, country: { regex: "(c)" } }));
    const won = await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "2028-01-01T00:00:00.000Z" });
    expect(won).toBe(true);
    const config = await configOf(id);
    const extraction = config.extraction as { fields: Record<string, unknown>; wait: unknown; constants: unknown; flightsSection: unknown };
    expect(extraction.fields.resort).toEqual(NEW);
    expect(extraction.fields.country).toEqual({ regex: "(c)" });
    expect(extraction.wait).toEqual({ textMatches: "Total" });
    expect(extraction.constants).toEqual({ tour_operator: "Acme" });
    expect(extraction.flightsSection).toEqual({ startLabel: "Flights" });
    expect(config.repairedFields).toEqual({
      resort: {
        promotedAt: "2028-01-01T00:00:00.000Z",
        failures: 0,
        successes: 0,
        previousRule: OLD,
        failurePages: [],
        failureOrgs: [],
        probation: true, // a new rule starts on probation (shadow-verified)
        agreements: 0,
        agreementPages: [],
        shadowRuns: 0,
      },
    });
    expect(Object.keys(config.repairCandidates as object)).toEqual(["country"]);
    expect(config.specNeedsReview).toBe(true);
  });

  it("promotes into a field that had no rule (previousRule null)", async () => {
    const id = await makeScraper(baseConfig({}));
    expect(await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: null, promotedAt: "t" })).toBe(true);
    const config = await configOf(id);
    expect((config.repairedFields as Record<string, { previousRule: unknown }>).resort.previousRule).toBeNull();
  });

  it("loses the race (0 rows, nothing changed) when the live rule is no longer the one validated", async () => {
    const id = await makeScraper(baseConfig({ resort: { regex: "someone else edited this" } }));
    const before = await configOf(id);
    expect(await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "t" })).toBe(false);
    expect(await configOf(id)).toEqual(before);
    // and a stale "no previous rule" is refused when a rule has appeared meanwhile
    expect(await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: null, promotedAt: "t" })).toBe(false);
  });

  it("rolls back to a non-null previousRule, clears repairedFields, records rejections and flags review", async () => {
    const id = await makeScraper(baseConfig({ resort: OLD }));
    await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "t" });
    const rejection = [{ ruleHash: "0123456789abcdef", rolledBackAt: "2028-02-01T00:00:00.000Z" }];
    expect(await scraperRepository.rollbackRepairedRule(id, { field: "resort", liveRule: NEW, previousRule: OLD, rejections: rejection })).toBe(true);
    const config = await configOf(id);
    expect((config.extraction as { fields: Record<string, unknown> }).fields.resort).toEqual(OLD);
    expect(config.repairedFields).toEqual({});
    expect(config.repairRejected).toEqual({ resort: rejection });
    expect(config.specNeedsReview).toBe(true);
  });

  it("rolls back by REMOVING the field rule when there was no previousRule", async () => {
    const id = await makeScraper(baseConfig({ country: { regex: "(c)" } }));
    await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: null, promotedAt: "t" });
    expect(await scraperRepository.rollbackRepairedRule(id, { field: "resort", liveRule: NEW, previousRule: null, rejections: [] })).toBe(true);
    const fields = ((await configOf(id)).extraction as { fields: Record<string, unknown> }).fields;
    expect(Object.keys(fields)).toEqual(["country"]);
  });

  it("refuses a rollback when a human changed the live rule meanwhile", async () => {
    const id = await makeScraper(baseConfig({ resort: OLD }));
    await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "t" });
    const picked = { from: "text", group: 1, regex: "Picked (.+)", origin: "picked" };
    await scraperRepository.mergeConfig(id, { extraction: { version: 1, fields: { resort: picked } } });
    expect(await scraperRepository.rollbackRepairedRule(id, { field: "resort", liveRule: NEW, previousRule: OLD, rejections: [] })).toBe(false);
    expect(((await configOf(id)).extraction as { fields: Record<string, unknown> }).fields.resort).toEqual(picked);
  });

  it("is a deliberate no-op when the config has no extraction.fields object", async () => {
    const id = await makeScraper({ captureOnly: true });
    const before = await configOf(id);
    expect(await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: null, promotedAt: "t" })).toBe(false);
    expect(await configOf(id)).toEqual(before);
    const noFields = await makeScraper({ extraction: { version: 1 } });
    expect(await scraperRepository.promoteRepairedRule(noFields, { field: "resort", rule: NEW, previousRule: null, promotedAt: "t" })).toBe(false);
  });

  it("writes rejections and rollback history only when given", async () => {
    const id = await makeScraper(baseConfig({ resort: OLD }));
    await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "t" });
    const history = [{ ruleHash: "0123456789abcdef", rolledBackAt: "2028-02-01T00:00:00.000Z" }];
    // a rollback that does not reject: repairRejected stays absent, rollback history is recorded
    expect(await scraperRepository.rollbackRepairedRule(id, { field: "resort", liveRule: NEW, previousRule: OLD, rollbacks: history })).toBe(true);
    let config = await configOf(id);
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks).toEqual({ resort: history });
    // an unproven probation: neither is written
    const other = await makeScraper(baseConfig({ resort: OLD }));
    await scraperRepository.promoteRepairedRule(other, { field: "resort", rule: NEW, previousRule: OLD, promotedAt: "t" });
    expect(await scraperRepository.rollbackRepairedRule(other, { field: "resort", liveRule: NEW, previousRule: OLD })).toBe(true);
    config = await configOf(other);
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks).toBeUndefined();
    expect((config.extraction as { fields: Record<string, unknown> }).fields.resort).toEqual(OLD);
  });

  it("batches monitoring counters with candidates in one write, dropping stale entries", async () => {
    const id = await makeScraper({ repairedFields: { resort: { failures: 0, successes: 1 }, country: { failures: 1, successes: 0 } } });
    await scraperRepository.upsertRepairCandidates(id, { accommodation: [candidate("z")] }, { set: { resort: { failures: 0, successes: 2 } }, drop: ["country"] });
    const config = await configOf(id);
    expect(config.repairedFields).toEqual({ resort: { failures: 0, successes: 2 } });
    expect(Object.keys(config.repairCandidates as object)).toEqual(["accommodation"]);
  });

  it("batches the AI-empty streaks into the SAME write, dropping ended streaks and overlaying updated ones", async () => {
    const entry = (streak: number) => ({ streak, pageKeys: ["p1", "p2"], lastAt: "2028-01-01T00:00:00.000Z" });
    const id = await makeScraper({ captureOnly: true, aiEmpty: { no_of_nights: entry(2), resort: entry(1) } });
    await scraperRepository.upsertRepairCandidates(id, { accommodation: [candidate("z")] }, { set: {}, drop: [] }, { set: { no_of_nights: { ...entry(3), pausedUntil: "2028-01-15T00:00:00.000Z" } }, drop: ["resort"] });
    const config = await configOf(id);
    expect(config.aiEmpty).toEqual({ no_of_nights: { ...entry(3), pausedUntil: "2028-01-15T00:00:00.000Z" } });
    expect(Object.keys(config.repairCandidates as object)).toEqual(["accommodation"]);
    expect(config.captureOnly).toBe(true);
  });

  it("creates aiEmpty when absent, and writes nothing under it when the streak update is empty", async () => {
    const id = await makeScraper({ captureOnly: true });
    await scraperRepository.upsertRepairCandidates(id, {}, undefined, { set: { resort: { streak: 1, pageKeys: ["p1"], lastAt: "t" } }, drop: [] });
    expect((await configOf(id)).aiEmpty).toEqual({ resort: { streak: 1, pageKeys: ["p1"], lastAt: "t" } });
    const other = await makeScraper({ captureOnly: true });
    await scraperRepository.upsertRepairCandidates(other, { accommodation: [candidate("z")] }, undefined, { set: {}, drop: [] });
    expect((await configOf(other)).aiEmpty).toBeUndefined();
  });
});

describe("scraperRepository: a repair attached as a backup behind a PICKED rule", () => {
  const PICK = { from: "text", group: 1, regex: "NOPE (.+)", origin: "picked", verifiedValue: "Old Hotel", strategy: "label-anchored", pickedAt: "2028-01-01T00:00:00.000Z" };
  const BACKUP = { from: "text", group: 1, regex: "Resort (.+)", origin: "ai-repaired", strategy: "label-anchored" };
  const config = (fields: Record<string, unknown>) => ({
    extraction: { version: 1, wait: { textMatches: "Total" }, constants: { tour_operator: "Acme" }, fields },
    repairCandidates: { resort: [candidate("x")], country: [candidate("y")] },
  });

  beforeEach(async () => {
    await truncateAll();
  });

  it("sets ONLY fields.<f>.backup: every key of the pick is untouched, the entry is flagged asBackup with a null previousRule", async () => {
    const id = await makeScraper(config({ resort: PICK, country: { regex: "(c)" } }));
    const won = await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: BACKUP, previousRule: null, promotedAt: "2028-01-01T00:00:00.000Z", asBackup: true, livePick: PICK });
    expect(won).toBe(true);
    const stored = await configOf(id);
    const fields = (stored.extraction as { fields: Record<string, Record<string, unknown>> }).fields;
    const { backup, ...pickAfter } = fields.resort;
    expect(pickAfter).toEqual(PICK);
    // jsonb does not keep key order, so compare the key SET, not the sequence.
    expect(Object.keys(pickAfter).sort()).toEqual(Object.keys(PICK).sort());
    expect(backup).toEqual(BACKUP);
    expect(fields.country).toEqual({ regex: "(c)" });
    expect(stored.repairedFields).toMatchObject({ resort: { asBackup: true, previousRule: null, probation: true, failures: 0 } });
    expect(Object.keys(stored.repairCandidates as object)).toEqual(["country"]);
    expect(stored.specNeedsReview).toBe(true);
  });

  it("loses the race when the human changed the pick meanwhile (nothing written)", async () => {
    const id = await makeScraper(config({ resort: { ...PICK, regex: "EDITED (.+)" } }));
    expect(await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: BACKUP, previousRule: null, promotedAt: "t", asBackup: true, livePick: PICK })).toBe(false);
    const stored = await configOf(id);
    expect((stored.extraction as { fields: Record<string, unknown> }).fields.resort).toEqual({ ...PICK, regex: "EDITED (.+)" });
    expect(stored.repairedFields).toBeUndefined();
  });

  it("rolls back by removing only the backup: the pick stays byte-for-byte, repairedFields is cleared, rejections recorded", async () => {
    const id = await makeScraper(config({ resort: PICK }));
    await scraperRepository.promoteRepairedRule(id, { field: "resort", rule: BACKUP, previousRule: null, promotedAt: "t", asBackup: true, livePick: PICK });
    const live = (await configOf(id)).extraction as { fields: Record<string, unknown> };
    const done = await scraperRepository.rollbackRepairedRule(id, {
      field: "resort",
      liveRule: live.fields.resort,
      previousRule: null,
      asBackup: true,
      rejections: [{ ruleHash: "aaaaaaaaaaaaaaaa", rolledBackAt: "t" }],
      rollbacks: [{ ruleHash: "aaaaaaaaaaaaaaaa", rolledBackAt: "t" }],
    });
    expect(done).toBe(true);
    const stored = await configOf(id);
    expect((stored.extraction as { fields: Record<string, unknown> }).fields.resort).toEqual(PICK);
    expect(stored.repairedFields).toEqual({});
    expect(stored.repairRejected).toEqual({ resort: [{ ruleHash: "aaaaaaaaaaaaaaaa", rolledBackAt: "t" }] });
    expect(stored.specNeedsReview).toBe(true);
  });

  it("refuses the backup rollback when the live rule is no longer the one being rolled back", async () => {
    const id = await makeScraper(config({ resort: { ...PICK, backup: BACKUP } }));
    expect(await scraperRepository.rollbackRepairedRule(id, { field: "resort", liveRule: { ...PICK, backup: { ...BACKUP, regex: "other" } }, previousRule: null, asBackup: true })).toBe(false);
    expect(((await configOf(id)).extraction as { fields: Record<string, unknown> }).fields.resort).toEqual({ ...PICK, backup: BACKUP });
  });
});
