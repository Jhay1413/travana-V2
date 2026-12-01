import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { extractFields, checkAiAllowed } = vi.hoisted(() => ({ extractFields: vi.fn(), checkAiAllowed: vi.fn() }));
vi.mock("./extraction/extraction-fallback-ai.service", () => ({ extractionFallbackAiService: { extractFields } }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage: vi.fn() } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { scraperService } from "./scraper.service";
import { scraperRepository } from "./scraper.repository";
import type { ExtractionSpec, FieldRule } from "./extraction/extraction.types";
import {
  MAX_ROLLBACKS_PER_RULE,
  PROBATION_MAX_SHADOW_RUNS,
  PROBATION_MIN_AGREEMENTS,
  PROMOTE_MIN_AGENCIES,
  PROMOTE_MIN_CONFIRMATIONS,
  REJECTION_EXPIRY_DAYS,
  ROLLBACK_AFTER_FAILURES,
} from "./extraction/repair-candidates";

// Whole auto-repair lifecycle against an in-memory stand-in for the supplier row: the real
// interpreter, validator, slice, verifier, candidate bookkeeping and promotion validation run;
// only the model, the usage gate and the repository (a faithful in-memory copy) are replaced.
// Thresholds are read from the exported constants, so changing one is a one-line edit.

const TAIL = [
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
];
// The failing rule below needs "NOPE"; the repaired rule anchors on the "Accommodation" label line.
const PAGE_LABELLED = ["Welcome to Acme Holidays", "Your holiday", "Accommodation", "Hotel Sol Playa", "Total price £1,200.00", "7 nights Half Board", "Departing 12 May 2028", ...TAIL].join("\n");
const PAGE_WRONG = ["Welcome to Acme Holidays", "Your holiday", "Accommodation", "Airport Transfers", "Hotel Sol Playa", "Total price £1,200.00", "7 nights Half Board", "Departing 12 May 2028", ...TAIL].join("\n");
const PAGE_BOTH = ["Welcome to Acme Holidays", "Your holiday", "Accommodation", "Hotel Sol Playa", "Total price £1,200.00", "7 nights Half Board", "Departure date", "12 May 2028", ...TAIL].join("\n");
const PAGE_UNLABELLED = ["Welcome to Acme Holidays", "Your holiday", "Stay at Hotel Sol Playa tonight", "Total price £1,200.00", "7 nights Half Board", "Departing 12 May 2028", ...TAIL].join("\n");

const OLD_RULE: FieldRule = { from: "text", group: 1, regex: "NOPE (.+)" };
const startSpec = (): ExtractionSpec =>
  ({
    version: 1,
    constants: { tour_operator: "Acme" },
    wait: { textMatches: "Total price" },
    fields: {
      accommodation: OLD_RULE,
      no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
      travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
      sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
    },
  }) as ExtractionSpec;
const AI_READ = { accommodation: { value: "Hotel Sol Playa", evidence: "Hotel Sol Playa" } };

type Config = Record<string, unknown> & {
  extraction: ExtractionSpec;
  repairCandidates?: Record<string, unknown[]>;
  repairedFields?: Record<
    string,
    {
      promotedAt: string;
      failures: number;
      successes: number;
      previousRule: FieldRule | null;
      probation?: boolean;
      agreements?: number;
      agreementPages?: string[];
      shadowRuns?: number;
      failurePages?: string[];
      failureOrgs?: string[];
      asBackup?: boolean;
    }
  >;
  repairRejected?: Record<string, { ruleHash: string; rolledBackAt: string }[]>;
  repairRollbacks?: Record<string, { ruleHash: string; rolledBackAt: string }[]>;
  aiEmpty?: Record<string, unknown>;
  specNeedsReview?: boolean;
};

describe("auto-promotion and rollback of repaired rules", () => {
  let config: Config;
  let promote: ReturnType<typeof vi.spyOn>;
  let rollback: ReturnType<typeof vi.spyOn>;
  let upsert: ReturnType<typeof vi.spyOn>;
  let archive: ReturnType<typeof vi.spyOn>;
  const savedKey = process.env.EMAIL_ENCRYPTION_KEY;
  const orgs = Math.max(PROMOTE_MIN_AGENCIES, 1);

  const fresh = (): Config => ({ extraction: startSpec(), captureOnly: true, deepLink: { hostIncludes: "acme.test", pathIncludes: "" } }) as Config;
  const live = (): FieldRule | undefined => config.extraction.fields.accommodation;

  // scraped_at is the wall clock; everything else must match exactly.
  const same = (x: unknown): string => JSON.stringify(x).replace(/"scraped_at":"[^"]*"/, "");

  const importPage = async (n: number, text = PAGE_LABELLED, orgId = "org-" + (n % orgs)) => {
    vi.spyOn(scraperService, "resolveByKey").mockImplementation(
      async () => ({ id: "s1", supplierKey: "acme", supplierName: "Acme", config: structuredClone(config), credentials: {} }) as never,
    );
    return scraperService.importFromPage(
      { url: "https://www.acme.test/deal/" + n, title: "Acme deal", text, supplierKey: "acme" },
      { orgId } as never,
    );
  };

  beforeEach(() => {
    process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
    vi.restoreAllMocks();
    extractFields.mockReset();
    extractFields.mockResolvedValue(AI_READ);
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    config = fresh();

    upsert = vi.spyOn(scraperRepository, "upsertRepairCandidates").mockImplementation(async (_id, entries, repaired, aiEmpty) => {
      if (aiEmpty) {
        const next = { ...(config.aiEmpty ?? {}) };
        for (const f of aiEmpty.drop) delete next[f];
        config.aiEmpty = { ...next, ...aiEmpty.set };
      }
      if (Object.keys(entries).length > 0) config.repairCandidates = { ...(config.repairCandidates ?? {}), ...entries };
      if (repaired) {
        const next = { ...(config.repairedFields ?? {}) };
        for (const f of repaired.drop) delete next[f];
        config.repairedFields = { ...next, ...(repaired.set as Config["repairedFields"]) };
      }
    });
    promote = vi.spyOn(scraperRepository, "promoteRepairedRule").mockImplementation(async (_id, a) => {
      const current = (config.extraction.fields as Record<string, FieldRule | undefined>)[a.field];
      // Faithful to the SQL: a backup attaches behind the live pick (guarded on it being unchanged); otherwise the rule is replaced.
      if (JSON.stringify(current ?? null) !== JSON.stringify((a.asBackup ? a.livePick : a.previousRule) ?? null)) return false;
      (config.extraction.fields as Record<string, unknown>)[a.field] = a.asBackup ? { ...current, backup: a.rule } : a.rule;
      config.repairedFields = { ...(config.repairedFields ?? {}), [a.field]: { promotedAt: a.promotedAt, failures: 0, successes: 0, previousRule: (a.asBackup ? null : (a.previousRule ?? null)) as FieldRule | null, ...(a.asBackup ? { asBackup: true } : {}), failurePages: [], failureOrgs: [], probation: true, agreements: 0, agreementPages: [], shadowRuns: 0 } };
      const { [a.field]: _gone, ...rest } = config.repairCandidates ?? {};
      config.repairCandidates = rest;
      config.specNeedsReview = true;
      return true;
    });
    rollback = vi.spyOn(scraperRepository, "rollbackRepairedRule").mockImplementation(async (_id, a) => {
      const current = (config.extraction.fields as Record<string, FieldRule | undefined>)[a.field];
      if (JSON.stringify(current) !== JSON.stringify(a.liveRule)) return false;
      if (a.asBackup) {
        const { backup: _gone, ...pick } = current as FieldRule;
        (config.extraction.fields as Record<string, unknown>)[a.field] = pick;
      } else if (a.previousRule == null) delete (config.extraction.fields as Record<string, unknown>)[a.field];
      else (config.extraction.fields as Record<string, unknown>)[a.field] = a.previousRule;
      const { [a.field]: _gone, ...rest } = config.repairedFields ?? {};
      config.repairedFields = rest;
      if (a.rejections) config.repairRejected = { ...(config.repairRejected ?? {}), [a.field]: a.rejections as { ruleHash: string; rolledBackAt: string }[] };
      if (a.rollbacks) config.repairRollbacks = { ...(config.repairRollbacks ?? {}), [a.field]: a.rollbacks as { ruleHash: string; rolledBackAt: string }[] };
      config.specNeedsReview = true;
      return true;
    });
    vi.spyOn(scraperRepository, "findArchivedSpec").mockResolvedValue(null);
    archive = vi.spyOn(scraperRepository, "archiveSpec").mockResolvedValue(undefined);
    vi.spyOn(scraperRepository, "mergeConfig").mockResolvedValue(null);
    vi.spyOn(scraperRepository, "update").mockResolvedValue(null);
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
    else process.env.EMAIL_ENCRYPTION_KEY = savedKey;
  });

  // Runs imports 1..count of the labelled page, each from a new canonical page.
  const runUntil = async (count: number) => {
    for (let n = 1; n <= count; n++) await importPage(n);
  };
  const promoteAt = PROMOTE_MIN_CONFIRMATIONS; // the first derivation counts as the first confirmation

  it("promotes exactly once, at the threshold, archiving the old spec first", async () => {
    await runUntil(promoteAt - 1);
    expect(promote).not.toHaveBeenCalled();
    await importPage(promoteAt);
    expect(promote).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledTimes(1);
    expect(archive.mock.invocationCallOrder[0]).toBeLessThan(promote.mock.invocationCallOrder[0]);
    expect((archive.mock.calls[0][0] as { extraction: ExtractionSpec }).extraction.fields.accommodation).toEqual(OLD_RULE);

    expect(live()?.origin).toBe("ai-repaired");
    expect(config.repairedFields?.accommodation).toMatchObject({ failures: 0, successes: 0, previousRule: OLD_RULE });
    expect(config.repairCandidates?.accommodation).toBeUndefined();
    expect(config.specNeedsReview).toBe(true);
    // Later imports do not promote again.
    await importPage(promoteAt + 1);
    expect(promote).toHaveBeenCalledTimes(1);
  });

  it("returns exactly the same response for the triggering import with promotion on, lost, or throwing", async () => {
    await runUntil(promoteAt - 1);
    const snapshot = structuredClone(config);

    const on = await importPage(promoteAt);
    expect(promote).toHaveBeenCalledTimes(1);

    config = structuredClone(snapshot);
    promote.mockResolvedValue(false); // lost the race: no change
    const lost = await importPage(promoteAt);

    config = structuredClone(snapshot);
    promote.mockRejectedValue(new Error("db down"));
    const thrown = await importPage(promoteAt);

    expect(same(lost)).toBe(same(on));
    expect(same(thrown)).toBe(same(on));
    expect(on.aiFilled).toEqual(["accommodation"]);
    expect(on.quote.accommodation).toBe("Hotel Sol Playa");
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).toContain("repair candidate recording failed");
  });

  it("is a no-op when it loses the race to a concurrent change of that field", async () => {
    await runUntil(promoteAt - 1);
    promote.mockResolvedValue(false);
    await importPage(promoteAt);
    expect(live()).toEqual(OLD_RULE);
    expect(config.repairedFields?.accommodation).toBeUndefined();
  });

  it("restores by removing the rule when there was no previous rule", async () => {
    delete (config.extraction.fields as Record<string, unknown>).accommodation;
    await runUntil(promoteAt);
    expect(config.repairedFields?.accommodation?.previousRule).toBeNull();
    for (let i = 1; i <= ROLLBACK_AFTER_FAILURES; i++) await importPage(promoteAt + i, PAGE_UNLABELLED);
    expect(live()).toBeUndefined();
  });

  it("drops a stale monitoring entry when a human changed the field, without touching extraction", async () => {
    await runUntil(promoteAt);
    const picked: FieldRule = { from: "text", group: 1, regex: "Accommodation\\s*\\n+([^\\n]+)", origin: "picked" };
    (config.extraction.fields as Record<string, unknown>).accommodation = picked;
    await importPage(promoteAt + 1);
    expect(config.repairedFields?.accommodation).toBeUndefined();
    expect(live()).toEqual(picked);
    expect(rollback).not.toHaveBeenCalled();
    expect(promote).toHaveBeenCalledTimes(1); // only the original promotion
  });

  it("never REPLACES a picked rule: a repair can only be attached behind it as a backup", async () => {
    (config.extraction.fields as Record<string, unknown>).accommodation = { ...OLD_RULE, origin: "picked" };
    await runUntil(promoteAt + 2);
    expect(promote).toHaveBeenCalledTimes(1);
    expect(promote.mock.calls[0][1]).toMatchObject({ asBackup: true });
    expect(live()?.origin).toBe("picked");
  });

  it("does not count the same canonical page twice (single-agency safe)", async () => {
    for (let i = 0; i < promoteAt + 2; i++) await importPage(1, PAGE_LABELLED, "org-0");
    expect(promote).not.toHaveBeenCalled();
    const list = config.repairCandidates?.accommodation as { confirmations: number; captureKeys: string[] }[];
    expect(list[0].confirmations).toBe(1);
    expect(list[0].captureKeys).toHaveLength(1);
  });

  it("promotes from a single agency when the agency minimum allows it, and still validates fresh", async () => {
    if (PROMOTE_MIN_AGENCIES > 1) return; // the multi-agency path is covered by the first tests
    for (let n = 1; n <= promoteAt; n++) await importPage(n, PAGE_LABELLED, "org-solo");
    expect(promote).toHaveBeenCalledTimes(1);
    expect(config.repairedFields?.accommodation).toBeDefined();
  });

  it("refuses a hand-edited candidate whose rule carries a non-lexicon word, even with counts above the thresholds", async () => {
    config.repairCandidates = {
      accommodation: [
        {
          rule: { from: "text", group: 1, regex: "(?:Accommodation|Jane Doe)\\s*\\n+\\s*([^\\n]+)", origin: "ai-repaired", strategy: "label-anchored" },
          strategy: "label-anchored",
          confirmations: 9,
          misses: 0,
          captureKeys: ["a", "b", "c"],
          orgKeys: ["x", "y"],
          firstSeenAt: "t",
          lastSeenAt: "t",
        },
      ],
    };
    await importPage(1);
    expect(promote).not.toHaveBeenCalled();
    expect(JSON.stringify((console.log as unknown as { mock: { calls: unknown[] } }).mock.calls)).toContain("reason=not_lexicon");
    expect(live()).toEqual(OLD_RULE);
  });

  it("only ever writes the one field: no wait / constants / other field in any write", async () => {
    await runUntil(promoteAt);
    const sent = JSON.stringify([promote.mock.calls, rollback.mock.calls, upsert.mock.calls]);
    for (const forbidden of ["wait", "constants", "tour_operator", "no_of_nights", "travel_date", "sales_price", "itineraryRegex", "Hotel Sol Playa", "org-"]) {
      expect(sent).not.toContain(forbidden);
    }
    const [, args] = promote.mock.calls[0] as [string, { field: string; rule: FieldRule }];
    expect(args.field).toBe("accommodation");
    expect(args.rule.origin).toBe("ai-repaired");
    expect(args.rule).not.toHaveProperty("verifiedValue");
    // Everything else in the stored spec is untouched.
    expect(config.extraction.wait).toEqual({ textMatches: "Total price" });
    expect(config.extraction.constants).toEqual({ tour_operator: "Acme" });
    expect(Object.keys(config.extraction.fields).sort()).toEqual(["accommodation", "no_of_nights", "sales_price", "travel_date"]);
  });

  // ─── Probation: shadow verification of a freshly promoted rule ─────────────
  const entry = () => config.repairedFields?.accommodation;
  const noAi = () => checkAiAllowed.mockResolvedValue({ allowed: false, remaining: 0, warnThresholdCrossed: true });

  it("asks the AI about a probation field even when nothing else is planned, without changing the response", async () => {
    await runUntil(promoteAt);
    expect(entry()?.probation).toBe(true);
    extractFields.mockClear();
    const snapshot = structuredClone(config);

    const shadowed = await importPage(promoteAt + 1);
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(extractFields.mock.calls[0][1].fields).toEqual(["accommodation"]);
    expect(shadowed.aiFilled).toEqual([]);
    expect(shadowed.quote.accommodation).toBe("Hotel Sol Playa");

    config = structuredClone(snapshot);
    extractFields.mockClear();
    noAi();
    const plain = await importPage(promoteAt + 1);
    expect(extractFields).not.toHaveBeenCalled();
    expect(same(shadowed)).toBe(same(plain));
  });

  it("counts an agreement once per distinct page and records a shadow run", async () => {
    await runUntil(promoteAt);
    await importPage(promoteAt + 1);
    expect(entry()).toMatchObject({ probation: true, agreements: 1, shadowRuns: 1, failures: 0, successes: 0 });
    await importPage(promoteAt + 1); // the same canonical page again
    expect(entry()).toMatchObject({ agreements: 1, shadowRuns: 2 });
    expect(entry()?.agreementPages).toHaveLength(1);
  });

  it("treats a usage limit, an AI failure and an unverifiable answer as no evidence", async () => {
    await runUntil(promoteAt);
    const before = structuredClone(entry());

    noAi();
    await importPage(promoteAt + 1);
    expect(entry()).toEqual(before); // not asked: not even a shadow run

    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    extractFields.mockRejectedValue(new Error("model down"));
    await importPage(promoteAt + 2);
    expect(entry()).toEqual(before);

    extractFields.mockResolvedValue({});
    await importPage(promoteAt + 3);
    expect(entry()).toMatchObject({ agreements: 0, failures: 0, shadowRuns: 1 });
  });

  it("does not count 'produced a value' as a success while on probation", async () => {
    await runUntil(promoteAt);
    noAi();
    await importPage(promoteAt + 1);
    expect(entry()?.successes).toBe(0);
  });

  it("graduates after the required agreements on distinct pages, then stops asking the AI", async () => {
    await runUntil(promoteAt);
    for (let i = 1; i <= PROBATION_MIN_AGREEMENTS; i++) await importPage(promoteAt + i);
    expect(entry()).toMatchObject({ probation: false, agreements: PROBATION_MIN_AGREEMENTS });
    extractFields.mockClear();
    const next = await importPage(promoteAt + PROBATION_MIN_AGREEMENTS + 1);
    expect(extractFields).not.toHaveBeenCalled();
    expect(next.aiFilled).toEqual([]);
    expect(entry()).toMatchObject({ probation: false, successes: 1 });
  });

  it("does not graduate on repeated agreements from one page", async () => {
    await runUntil(promoteAt);
    for (let i = 0; i < PROBATION_MIN_AGREEMENTS + 2; i++) await importPage(promoteAt + 1);
    expect(entry()).toMatchObject({ probation: true, agreements: 1 });
  });

  it("rolls back an unproven probation without rejecting the rule", async () => {
    await runUntil(promoteAt);
    extractFields.mockResolvedValue({}); // asked, nothing verifiable, every time
    for (let i = 1; i <= PROBATION_MAX_SHADOW_RUNS; i++) await importPage(promoteAt + i);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(live()).toEqual(OLD_RULE);
    expect(entry()).toBeUndefined();
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks?.accommodation).toHaveLength(1);
    expect(config.repairRollbacks?.accommodation?.[0]).toMatchObject({ unproven: true }); // recorded, flagged, never a rejection
    expect(archive).toHaveBeenCalledTimes(1); // only the pre-promotion archive; a rollback never archives
  });

  // ─── Rollback: distinct pages, distinct orgs, expiry ───────────────────────
  const twoOrgs = (n: number) => "org-" + (n % 2);

  it("rolls a wrong-but-valid-looking rule back when the AI disagrees on two distinct pages", async () => {
    await runUntil(promoteAt);
    const first = await importPage(promoteAt + 1, PAGE_WRONG, twoOrgs(1));
    expect(first.quote.accommodation).toBe("Airport Transfers"); // the response keeps the rule's value
    expect(first.aiFilled).toEqual([]);
    expect(entry()).toMatchObject({ failures: 1 });
    expect(rollback).not.toHaveBeenCalled();
    await importPage(promoteAt + 2, PAGE_WRONG, twoOrgs(2));
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(live()).toEqual(OLD_RULE);
    expect(entry()).toBeUndefined();
    expect(config.repairRejected?.accommodation).toHaveLength(1); // two pages from two orgs: rejected
    expect(config.repairRejected?.accommodation?.[0].ruleHash).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(config.repairRejected)).not.toContain("Airport");
  });

  it("never rolls back because the same page was imported twice", async () => {
    await runUntil(promoteAt);
    for (let i = 0; i < ROLLBACK_AFTER_FAILURES + 2; i++) await importPage(promoteAt + 1, PAGE_UNLABELLED);
    expect(entry()).toMatchObject({ failures: 1 });
    expect(rollback).not.toHaveBeenCalled();
    expect(live()?.origin).toBe("ai-repaired");
  });

  it("lets an agreement on another page break a failure streak", async () => {
    await runUntil(promoteAt);
    await importPage(promoteAt + 1, PAGE_UNLABELLED);
    expect(entry()?.failures).toBe(1);
    await importPage(promoteAt + 2); // labelled page: AI agrees
    expect(entry()).toMatchObject({ failures: 0, agreements: 1 });
    await importPage(promoteAt + 3, PAGE_UNLABELLED);
    expect(rollback).not.toHaveBeenCalled();
    expect(entry()?.failures).toBe(1);
  });

  it("does not let one org on its own permanently reject a rule: it can be promoted again later", async () => {
    await runUntil(promoteAt);
    for (let i = 1; i <= ROLLBACK_AFTER_FAILURES; i++) await importPage(promoteAt + i, PAGE_UNLABELLED, "org-solo");
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(live()).toEqual(OLD_RULE);
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks?.accommodation).toHaveLength(1);

    for (let n = 100; n < 100 + promoteAt; n++) await importPage(n);
    expect(promote).toHaveBeenCalledTimes(2);
    expect(live()?.origin).toBe("ai-repaired");
  });

  // One promotion cycle: promoteAt labelled imports (new pages from `from`), then ROLLBACK_AFTER_FAILURES failing pages.
  const flap = async (from: number, org = "org-solo") => {
    for (let n = from; n < from + promoteAt; n++) await importPage(n, PAGE_LABELLED, org);
    for (let i = 0; i < ROLLBACK_AFTER_FAILURES; i++) await importPage(from + 50 + i, PAGE_UNLABELLED, org);
  };

  it("lets one org flap a rule twice without ever rejecting it", async () => {
    await flap(1);
    expect(rollback).toHaveBeenCalledTimes(1);
    await flap(100);
    expect(promote).toHaveBeenCalledTimes(2);
    expect(rollback).toHaveBeenCalledTimes(2);
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks?.accommodation).toHaveLength(2);
  });

  it("rejects a rule on a second rollback caused by a DIFFERENT org", async () => {
    await flap(1, "org-a");
    await flap(100, "org-b");
    expect(rollback).toHaveBeenCalledTimes(2);
    expect(config.repairRejected?.accommodation).toHaveLength(1);
    promote.mockClear();
    for (let n = 300; n < 300 + promoteAt + 2; n++) await importPage(n);
    expect(promote).not.toHaveBeenCalled();
    expect(live()).toEqual(OLD_RULE);
  });

  it("pauses a flapping rule after the rollback limit, while still recording candidates", async () => {
    for (let i = 0; i < MAX_ROLLBACKS_PER_RULE; i++) await flap(1 + i * 200);
    expect(rollback).toHaveBeenCalledTimes(MAX_ROLLBACKS_PER_RULE);
    expect(config.repairRejected).toBeUndefined(); // a pause, not a rejection
    promote.mockClear();
    for (let n = 900; n < 900 + promoteAt + 2; n++) await importPage(n);
    expect(promote).not.toHaveBeenCalled();
    expect(live()).toEqual(OLD_RULE);
    const list = config.repairCandidates?.accommodation as { confirmations: number }[];
    expect(list[0].confirmations).toBeGreaterThanOrEqual(promoteAt); // still recorded and confirmed
  });

  it("counts unproven probations toward the same pause", async () => {
    extractFields.mockResolvedValue({});
    for (let i = 0; i < MAX_ROLLBACKS_PER_RULE; i++) {
      // derivation needs the AI to read the field, so use the real read for the promotion imports only
      extractFields.mockResolvedValue(AI_READ);
      const from = 1 + i * 300;
      for (let n = from; n < from + promoteAt; n++) await importPage(n);
      extractFields.mockResolvedValue({}); // probation: asked, nothing verifiable, every time
      for (let r = 1; r <= PROBATION_MAX_SHADOW_RUNS; r++) await importPage(from + 100 + r);
    }
    expect(rollback).toHaveBeenCalledTimes(MAX_ROLLBACKS_PER_RULE);
    expect(config.repairRejected).toBeUndefined();
    expect(config.repairRollbacks?.accommodation?.every((r) => r.unproven)).toBe(true);
    extractFields.mockResolvedValue(AI_READ);
    promote.mockClear();
    for (let n = 2000; n < 2000 + promoteAt + 2; n++) await importPage(n);
    expect(promote).not.toHaveBeenCalled();
  });

  it("archives the spec with another field's live auto-repair put back to its previous rule", async () => {
    const dateOld: FieldRule = { from: "text", group: 1, regex: "NOPE (.+)", transform: "date" };
    (config.extraction.fields as Record<string, unknown>).travel_date = dateOld;
    // Field A (accommodation) is promoted first: the AI only reads it.
    extractFields.mockResolvedValue(AI_READ);
    for (let n = 1; n <= promoteAt; n++) await importPage(n, PAGE_BOTH.replace("Departure date\n12 May 2028", "Departing 12 May 2028"));
    expect(promote).toHaveBeenCalledTimes(1);
    expect(live()?.origin).toBe("ai-repaired");
    // Field B (travel_date) gets promoted later, while A is still live and on probation. Phase A asked the AI for
    // travel_date too and got nothing back, which paused it (aiEmpty); the pause is lifted here as if it had expired.
    config.aiEmpty = {};
    extractFields.mockResolvedValue({ ...AI_READ, travel_date: { value: "2028-05-12", evidence: "12 May 2028" } });
    for (let n = 100; n < 100 + promoteAt; n++) await importPage(n, PAGE_BOTH);
    expect(promote.mock.calls.map((c) => (c[1] as { field: string }).field)).toEqual(["accommodation", "travel_date"]);
    expect(archive).toHaveBeenCalledTimes(2);
    const archived = (archive.mock.calls[1][0] as { extraction: ExtractionSpec }).extraction;
    expect(archived.fields.accommodation).toEqual(OLD_RULE); // not A's unmonitored ai-repaired rule
    expect(archived.fields.travel_date).toEqual(dateOld);
    expect(live()?.origin).toBe("ai-repaired"); // the live spec keeps A's repair
  });


  it("ignores rejections older than the expiry window", async () => {
    await runUntil(promoteAt);
    await importPage(promoteAt + 1, PAGE_WRONG, twoOrgs(1));
    await importPage(promoteAt + 2, PAGE_WRONG, twoOrgs(2));
    expect(config.repairRejected?.accommodation).toHaveLength(1);

    promote.mockClear();
    for (let n = 100; n < 100 + promoteAt; n++) await importPage(n);
    expect(promote).not.toHaveBeenCalled(); // still rejected

    const old = new Date(Date.now() - (REJECTION_EXPIRY_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    for (const list of Object.values(config.repairRejected ?? {})) for (const r of list) r.rolledBackAt = old;
    config.repairCandidates = {}; // start recording afresh
    for (let n = 200; n < 200 + promoteAt; n++) await importPage(n);
    expect(promote).toHaveBeenCalledTimes(1);
  });

  it("archives only before a promotion, never on a rollback", async () => {
    await runUntil(promoteAt);
    expect(archive).toHaveBeenCalledTimes(1);
    for (let i = 1; i <= ROLLBACK_AFTER_FAILURES; i++) await importPage(promoteAt + i, PAGE_UNLABELLED);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(archive).toHaveBeenCalledTimes(1);
    expect((archive.mock.calls[0][0] as { extraction: ExtractionSpec }).extraction.fields.accommodation).toEqual(OLD_RULE);
  });

  // ─── A repair behind a hand-picked rule (backup) ───────────────────────────
  // A picked rule is never replaced or edited. When it resolves EMPTY and the AI verified a value, a repair is
  // recorded and, after the usual checks and probation, attached as `backup` behind the pick.
  const PICK: FieldRule = {
    from: "text",
    group: 1,
    regex: "NOPE (.+)",
    origin: "picked",
    verifiedValue: "Old Hotel",
    strategy: "label-anchored",
    pickedAt: "2028-01-01T00:00:00.000Z",
  };
  const pickItself = (): FieldRule => {
    const { backup: _backup, ...pick } = live() as FieldRule;
    return pick;
  };
  const withPick = (): void => {
    (config.extraction.fields as Record<string, unknown>).accommodation = structuredClone(PICK);
  };

  it("records candidates for an empty picked rule and attaches the repair as a backup, leaving the pick byte-identical", async () => {
    withPick();
    await runUntil(promoteAt - 1);
    expect(promote).not.toHaveBeenCalled();
    expect(config.repairCandidates?.accommodation).toBeDefined(); // recorded behind the pick
    await importPage(promoteAt);

    expect(promote).toHaveBeenCalledTimes(1);
    expect(promote.mock.calls[0][1]).toMatchObject({ field: "accommodation", asBackup: true, previousRule: null });
    expect(live()?.backup).toMatchObject({ origin: "ai-repaired", strategy: "label-anchored" });
    expect(JSON.stringify(pickItself())).toBe(JSON.stringify(PICK)); // every key of the pick, same order, same values
    expect(entry()).toMatchObject({ asBackup: true, probation: true, previousRule: null, failures: 0 });
    expect(config.specNeedsReview).toBe(true);
    expect(config.repairCandidates?.accommodation).toBeUndefined();
    // The archive is taken BEFORE the promotion and holds the pick without any backup.
    expect(archive).toHaveBeenCalledTimes(1);
    expect(archive.mock.invocationCallOrder[0]).toBeLessThan(promote.mock.invocationCallOrder[0]);
    expect((archive.mock.calls[0][0] as { extraction: ExtractionSpec }).extraction.fields.accommodation).toEqual(PICK);
  });

  it("never records or promotes anything for a picked field whose value is NOT empty", async () => {
    (config.extraction.fields as Record<string, unknown>).accommodation = { ...PICK, regex: "Accommodation\\s*\\n+([^\\n]+)" };
    await runUntil(promoteAt + 2);
    expect(extractFields).not.toHaveBeenCalled(); // not planned: nothing for the AI to read
    expect(promote).not.toHaveBeenCalled();
    expect(config.repairCandidates?.accommodation).toBeUndefined();
  });

  it("never lays a second backup over a pick that already has one", async () => {
    (config.extraction.fields as Record<string, unknown>).accommodation = { ...PICK, backup: { from: "text", group: 1, regex: "NOPE2 (.+)", origin: "ai-repaired" } };
    await runUntil(promoteAt + 2);
    expect(promote).not.toHaveBeenCalled();
    expect(config.repairCandidates?.accommodation).toBeUndefined();
  });

  it("refuses a hand-edited candidate that carries a nested backup", async () => {
    withPick();
    config.repairCandidates = {
      accommodation: [
        {
          rule: { from: "text", group: 1, regex: "(?:^|\\n)\\s*Accommodation\\s*\\n+\\s*([^\\n]+)", origin: "ai-repaired", strategy: "label-anchored", backup: { regex: "(x)" } },
          strategy: "label-anchored",
          confirmations: 9,
          misses: 0,
          captureKeys: ["a", "b", "c"],
          orgKeys: ["x", "y"],
          firstSeenAt: "t",
          lastSeenAt: "t",
        },
      ],
    };
    await importPage(1);
    expect(promote).not.toHaveBeenCalled();
    expect(JSON.stringify((console.log as unknown as { mock: { calls: unknown[] } }).mock.calls)).toContain("reason=rule_invalid");
    expect(live()).toEqual(PICK);
  });

  it("serves the value from the backup while the pick is empty, still warns that the pick needs a human, and shadow-verifies the backup", async () => {
    withPick();
    await runUntil(promoteAt);
    extractFields.mockClear();
    const result = await importPage(promoteAt + 1);
    expect(result.quote.accommodation).toBe("Hotel Sol Playa");
    expect(result.validation.issues.find((i) => i.code === "PICKED_FIELD_MISSED" && i.field === "accommodation")?.level).toBe("warn");
    // The field has a value, so it is not planned; it is asked only as a shadow field (probation).
    expect(extractFields).toHaveBeenCalledTimes(1);
    expect(extractFields.mock.calls[0][1]).toMatchObject({ fields: ["accommodation"], shadow: ["accommodation"] });
    expect(result.aiFilled).toEqual([]);
    expect(entry()).toMatchObject({ probation: true, agreements: 1, shadowRuns: 1 });
  });

  it("lets the pick win again when it matches, without asking the AI or crediting the backup", async () => {
    withPick();
    await runUntil(promoteAt);
    (config.extraction.fields as Record<string, FieldRule>).accommodation = { ...(live() as FieldRule), regex: "Accommodation\\s*\\n+([^\\n]+)" }; // the human fixes the pick
    extractFields.mockClear();
    const before = structuredClone(entry());
    const result = await importPage(promoteAt + 1);
    expect(result.quote.accommodation).toBe("Hotel Sol Playa");
    expect(result.validation.issues.some((i) => i.code === "PICKED_FIELD_MISSED")).toBe(false);
    expect(extractFields).not.toHaveBeenCalled();
    expect(entry()).toEqual(before); // neutral: the backup did not do the work
  });

  it("graduates the backup after the required agreements, then stops asking the AI", async () => {
    withPick();
    await runUntil(promoteAt);
    for (let i = 1; i <= PROBATION_MIN_AGREEMENTS; i++) await importPage(promoteAt + i);
    expect(entry()).toMatchObject({ probation: false, asBackup: true, agreements: PROBATION_MIN_AGREEMENTS });
    extractFields.mockClear();
    await importPage(promoteAt + PROBATION_MIN_AGREEMENTS + 1);
    expect(extractFields).not.toHaveBeenCalled();
    expect(entry()).toMatchObject({ successes: 1 }); // earned: the backup filled the field
  });

  it("rolls back a backup the AI disagrees with on two distinct pages, leaving the pick intact and removing only the backup", async () => {
    withPick();
    await runUntil(promoteAt);
    await importPage(promoteAt + 1, PAGE_WRONG, twoOrgs(1)); // the backup reads "Airport Transfers"; the AI says the hotel
    expect(entry()).toMatchObject({ failures: 1 });
    expect(rollback).not.toHaveBeenCalled();
    await importPage(promoteAt + 2, PAGE_WRONG, twoOrgs(2));
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(rollback.mock.calls[0][1]).toMatchObject({ field: "accommodation", asBackup: true });
    expect(live()).toEqual(PICK); // no backup, the pick untouched
    expect(JSON.stringify(live())).toBe(JSON.stringify(PICK));
    expect(config.repairedFields?.accommodation).toBeUndefined();
    expect(config.repairRejected?.accommodation).toHaveLength(1); // two pages from two orgs
    expect(archive).toHaveBeenCalledTimes(1); // a rollback never archives
  });

  it("rolls back a backup that fails on distinct pages (nothing found, so the AI is needed again)", async () => {
    withPick();
    await runUntil(promoteAt);
    for (let i = 1; i <= ROLLBACK_AFTER_FAILURES; i++) await importPage(promoteAt + i, PAGE_UNLABELLED);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(live()).toEqual(PICK);
    expect(config.repairRollbacks?.accommodation).toHaveLength(1);
  });

  it("drops the monitoring entry and the backup when a human re-picks the field (the new pick replaces the whole rule)", async () => {
    withPick();
    await runUntil(promoteAt);
    // What savePicks / applyPickedFields does: the derived rule replaces the field's rule wholesale.
    const repick: FieldRule = { from: "text", group: 1, regex: "Accommodation\\s*\\n+([^\\n]+)", origin: "picked", pickedAt: "2028-02-01T00:00:00.000Z" };
    (config.extraction.fields as Record<string, unknown>).accommodation = repick;
    await importPage(promoteAt + 1);
    expect(config.repairedFields?.accommodation).toBeUndefined();
    expect(live()).toEqual(repick);
    expect(live()?.backup).toBeUndefined();
    expect(rollback).not.toHaveBeenCalled();
  });

  it("is a no-op when it loses the race to a concurrent change of the pick", async () => {
    withPick();
    await runUntil(promoteAt - 1);
    promote.mockResolvedValue(false);
    await importPage(promoteAt);
    expect(live()).toEqual(PICK);
    expect(config.repairedFields?.accommodation).toBeUndefined();
  });

  // A pick that is CORRECTLY empty on a page (e.g. a room not chosen yet) must not be filled by a backup the AI cannot verify.
  const attachedBackup = (): void => {
    (config.extraction.fields as Record<string, unknown>).accommodation = {
      ...PICK,
      backup: { from: "text", group: 1, regex: "(?:^|\\n)\\s*Accommodation\\s*\\n+\\s*([^\\n]+)", origin: "ai-repaired", strategy: "label-anchored" },
    };
    config.repairedFields = {
      accommodation: { promotedAt: "2028-01-01T00:00:00.000Z", failures: 0, successes: 0, previousRule: null, asBackup: true, probation: true, agreements: 0, agreementPages: [], shadowRuns: 0, failurePages: [], failureOrgs: [] },
    };
  };

  it("counts a backup that fills a field the AI says is NOT on the page as a failure, and rolls it back after two distinct pages", async () => {
    attachedBackup();
    extractFields.mockResolvedValue({}); // asked, answered, nothing stated
    const first = await importPage(1, PAGE_LABELLED, twoOrgs(1));
    expect(first.quote.accommodation).toBe("Hotel Sol Playa"); // the import itself still carries the backup's value
    expect(entry()).toMatchObject({ failures: 1, shadowRuns: 1, agreements: 0 });
    expect(rollback).not.toHaveBeenCalled();
    await importPage(1, PAGE_LABELLED, twoOrgs(1)); // the same page again says nothing new
    expect(entry()).toMatchObject({ failures: 1 });
    await importPage(2, PAGE_LABELLED, twoOrgs(2));
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(rollback.mock.calls[0][1]).toMatchObject({ asBackup: true });
    expect(live()).toEqual(PICK);
  });

  it("does not fail a backup when the AI is unavailable, and graduates one the AI agrees with", async () => {
    attachedBackup();
    extractFields.mockImplementation(async (_s: unknown, _p: unknown, ctx: { report?: { status?: string } }) => {
      if (ctx.report) ctx.report.status = "unavailable";
      return {};
    });
    await importPage(1);
    await importPage(2);
    expect(entry()).toMatchObject({ failures: 0, shadowRuns: 0 });
    expect(rollback).not.toHaveBeenCalled();

    extractFields.mockReset();
    extractFields.mockResolvedValue(AI_READ);
    for (let i = 3; i < 3 + PROBATION_MIN_AGREEMENTS; i++) await importPage(i);
    expect(entry()).toMatchObject({ probation: false, agreements: PROBATION_MIN_AGREEMENTS });
  });

  it("treats an unavailable AI as no evidence for a probation field: no shadow run, no disagreement", async () => {
    await runUntil(promoteAt);
    const before = structuredClone(entry());
    extractFields.mockImplementation(async (_s: unknown, _p: unknown, ctx: { report?: { status?: string } }) => {
      if (ctx.report) ctx.report.status = "unavailable";
      return {};
    });
    await importPage(promoteAt + 1);
    expect(entry()).toEqual(before);
  });
});
