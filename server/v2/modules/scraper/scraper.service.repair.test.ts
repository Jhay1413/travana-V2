import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { extractFields, checkAiAllowed } = vi.hoisted(() => ({ extractFields: vi.fn(), checkAiAllowed: vi.fn() }));
vi.mock("./extraction/extraction-fallback-ai.service", () => ({ extractionFallbackAiService: { extractFields } }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage: vi.fn() } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { scraperService } from "./scraper.service";
import { scraperRepository } from "./scraper.repository";
import type { ExtractionSpec } from "./extraction/extraction.types";

// AI repair candidates are RECORD-ONLY: these tests lock that recording never changes the
// import response, never writes config.extraction, and stores hashes only.
const PAGE_TAIL = [
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
];
// Personal data that must never reach the tenant-readable config.
const PASSENGER_LINES = ["Lead passenger Mrs Jane Doe", "Booking ref QX-AB1"];
// Passenger name and booking ref sit ON the anchor line directly above the value.
const PASSENGER_ANCHOR_PAGE = [
  "Welcome to Acme Holidays",
  "Your holiday",
  "Lead passenger Mrs Jane Doe QX-AB1",
  "Hotel Sol Playa",
  "Total price £1,200.00",
  "7 nights Half Board",
  "Departing 12 May 2028",
  ...PAGE_TAIL,
].join("\n");
const REPAIR_PAGE = [
  ...PASSENGER_LINES,
  "Welcome to Acme Holidays",
  "Your holiday",
  "Accommodation",
  "Hotel Sol Playa",
  "Total price £1,200.00",
  "7 nights Half Board",
  "Departing 12 May 2028",
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
].join("\n");

const specWith = (accommodation: Record<string, unknown>): ExtractionSpec =>
  ({
    version: 1,
    fields: {
      accommodation,
      no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
      travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
      sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
    },
  }) as ExtractionSpec;
const FAILING_SPEC = (): ExtractionSpec => specWith({ from: "text", group: 1, regex: "NOPE (.+)" });
const AI_READ = { accommodation: { value: "Hotel Sol Playa", evidence: "Hotel Sol Playa" } };

type Entries = Record<string, { rule: Record<string, unknown>; captureKeys: string[]; orgKeys: string[]; confirmations: number; misses: number }[]>;

describe("importFromPage repair candidates", () => {
  let upsert: ReturnType<typeof vi.spyOn>;
  let merge: ReturnType<typeof vi.spyOn>;
  let update: ReturnType<typeof vi.spyOn>;
  const savedKey = process.env.EMAIL_ENCRYPTION_KEY;

  const run = async (opts: { id?: string | null; existing?: unknown; spec?: ExtractionSpec; orgId?: string; text?: string } = {}) => {
    vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
      ...(opts.id === null ? {} : { id: opts.id ?? "scraper-1" }),
      supplierKey: "acme",
      supplierName: "Acme",
      config: {
        extraction: opts.spec ?? FAILING_SPEC(),
        captureOnly: true,
        deepLink: { hostIncludes: "acme.test", pathIncludes: "" },
        ...(opts.existing ? { repairCandidates: opts.existing } : {}),
      },
      credentials: {},
    } as never);
    return scraperService.importFromPage(
      { url: "https://www.acme.test/deal/1?secret=abc", title: "Acme deal", text: opts.text ?? REPAIR_PAGE, supplierKey: "acme" },
      { orgId: opts.orgId ?? "org-1" } as never,
    );
  };
  // scraped_at is the wall clock; everything else must match exactly.
  const same = (x: unknown): string => JSON.stringify(x).replace(/"scraped_at":"[^"]*"/, "");
  const written = (call = 0): Entries => upsert.mock.calls[call][1] as Entries;

  beforeEach(() => {
    process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
    extractFields.mockReset();
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.restoreAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    upsert = vi.spyOn(scraperRepository, "upsertRepairCandidates").mockResolvedValue(undefined);
    merge = vi.spyOn(scraperRepository, "mergeConfig").mockResolvedValue(null);
    update = vi.spyOn(scraperRepository, "update").mockResolvedValue(null);
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
    else process.env.EMAIL_ENCRYPTION_KEY = savedKey;
  });

  it("records one candidate write after an AI fill, with hashes and no page content", async () => {
    extractFields.mockResolvedValue(AI_READ);
    const result = await run();
    expect(result.aiFilled).toEqual(["accommodation"]);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert.mock.calls[0][0]).toBe("scraper-1");
    expect(Object.keys(written())).toEqual(["accommodation"]);
    const [cand] = written().accommodation;
    expect(cand.rule.origin).toBe("ai-repaired");
    expect(cand.confirmations).toBe(1);
    expect(cand.captureKeys[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(cand.orgKeys[0]).toMatch(/^[0-9a-f]{16}$/);
    const json = JSON.stringify(upsert.mock.calls[0]);
    for (const raw of ["org-1", "acme.test", "/deal/1", "secret=abc", "Hotel Sol Playa", "1,200", "Jane", "Doe", "QX-AB1", "passenger", "Welcome", "Acme Holidays"]) {
      expect(json).not.toContain(raw);
    }
    // The only words in the stored rule are label words.
    expect(cand.rule.regex).toMatch(/Accommodation/);
  });

  it("stores nothing when a passenger name and booking ref sit on the anchor line", async () => {
    extractFields.mockResolvedValue(AI_READ);
    const result = await run({ text: PASSENGER_ANCHOR_PAGE });
    expect(result.aiFilled).toEqual(["accommodation"]);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("canonicalises nothing but hashes: the same page with a trailing slash or other case counts as one page", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run();
    const first = written().accommodation;
    upsert.mockClear();
    vi.spyOn(scraperService, "resolveByKey").mockResolvedValue({
      id: "scraper-1",
      supplierKey: "acme",
      supplierName: "Acme",
      config: { extraction: FAILING_SPEC(), captureOnly: true, deepLink: { hostIncludes: "acme.test", pathIncludes: "" }, repairCandidates: { accommodation: first } },
      credentials: {},
    } as never);
    await scraperService.importFromPage(
      { url: "https://WWW.Acme.test//Deal/1/", title: "Acme deal", text: REPAIR_PAGE, supplierKey: "acme" },
      { orgId: "org-1" } as never,
    );
    expect(written().accommodation[0].confirmations).toBe(1);
    expect(written().accommodation[0].captureKeys).toHaveLength(1);
  });

  it("never writes config.extraction (or any other config key) on this path", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run();
    expect(merge).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(Object.keys(written())).not.toContain("extraction");
  });

  it("records nothing when the AI filled nothing (a required field such as accommodation is never counted toward a pause)", async () => {
    extractFields.mockResolvedValue({});
    const result = await run();
    expect(result.aiFilled).toEqual([]);
    expect(upsert).not.toHaveBeenCalled();
  });

  it("records nothing when there is no stored spec id", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run({ id: null });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("records a candidate for a picked field whose rule resolved EMPTY (it can only ever sit behind the pick as a backup)", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run({ spec: specWith({ from: "text", group: 1, regex: "NOPE (.+)", origin: "picked" }) });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(Object.keys(written())).toEqual(["accommodation"]);
    expect((written() as Entries).accommodation[0].rule.origin).toBe("ai-repaired");
  });

  it("never records a field whose picked rule produced a value (it is not even put to the AI)", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run({ spec: specWith({ from: "text", group: 1, regex: "Accommodation\\s*\\n+([^\\n]+)", origin: "picked" }) });
    expect(extractFields).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it("leaves the import response byte-identical when recording fails", async () => {
    extractFields.mockResolvedValue(AI_READ);
    const ok = await run();
    upsert.mockRejectedValue(new Error("db down: Hotel Sol Playa"));
    const failed = await run();
    expect(same(failed)).toBe(same(ok));
    const logged = JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);
    expect(logged).toContain("repair candidate recording failed");
    expect(logged).not.toContain("Hotel Sol Playa");
  });

  it("skips recording silently when the server secret is missing", async () => {
    extractFields.mockResolvedValue(AI_READ);
    const ok = await run();
    upsert.mockClear();
    delete process.env.EMAIL_ENCRYPTION_KEY;
    const result = await run();
    expect(upsert).not.toHaveBeenCalled();
    expect(same(result)).toBe(same(ok));
  });

  it("counts a later confirmation from another agency but not a repeat from the same one", async () => {
    extractFields.mockResolvedValue(AI_READ);
    await run();
    const first = written().accommodation;
    upsert.mockClear();

    await run({ existing: { accommodation: first }, orgId: "org-1" });
    expect(written().accommodation).toHaveLength(1);
    expect(written().accommodation[0].confirmations).toBe(1);
    upsert.mockClear();

    await run({ existing: { accommodation: first }, orgId: "org-2" });
    expect(written().accommodation).toHaveLength(1);
    expect(written().accommodation[0].confirmations).toBe(2);
    expect(written().accommodation[0].orgKeys).toHaveLength(2);
  });

  it("counts a miss against an existing candidate that no longer reproduces the AI value", async () => {
    extractFields.mockResolvedValue(AI_READ);
    const stale = {
      rule: { from: "text", regex: "Nothing like this (\\w+)", group: 1, origin: "ai-repaired" },
      strategy: "label-anchored",
      confirmations: 2,
      misses: 0,
      captureKeys: ["a"],
      orgKeys: ["b"],
      firstSeenAt: "t",
      lastSeenAt: "t",
    };
    await run({ existing: { accommodation: [stale] } });
    const list = written().accommodation;
    expect(list.find((c) => c.rule.regex === stale.rule.regex)?.misses).toBe(1);
    expect(list).toHaveLength(2); // plus a freshly derived candidate
  });
});
