import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// The REAL fallback AI service runs here (only the OpenAI client and the usage gate are replaced), so the whole
// chain is exercised: answer cache -> status -> AI-empty streak -> one batched write -> pause -> plan.
const { create, getOpenAI, recordAiUsage, checkAiAllowed } = vi.hoisted(() => ({ create: vi.fn(), getOpenAI: vi.fn(), recordAiUsage: vi.fn(), checkAiAllowed: vi.fn() }));
vi.mock("../../utils/ai-model", () => ({ CHAT_MODEL: "test-chat-model", getOpenAI }));
vi.mock("../usage/usage.service", () => ({ usageService: { checkAiAllowed, recordAiUsage } }));
vi.mock("./extraction/flight-extraction-ai.service", () => ({
  flightExtractionAiService: { refineQuoteFlights: vi.fn().mockResolvedValue(false), refineDirectionFlights: vi.fn().mockResolvedValue(false) },
}));
import { scraperService } from "./scraper.service";
import { scraperRepository } from "./scraper.repository";
import { clearFallbackAnswerCache } from "./extraction/extraction-fallback-ai.service";
import { AI_EMPTY_PAUSE_AFTER, AI_EMPTY_PAUSE_DAYS } from "./extraction/ai-empty";
import type { AiEmptyEntry, ExtractionSpec } from "./extraction/extraction.types";

const TAIL = [
  "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.",
];
// room_type is an OPTIONAL field: its picked rule never matches, so the AI is asked for it on every import.
const page = (room?: string): string =>
  ["Welcome to Acme Holidays", "Your holiday", "Accommodation", "Hotel Sol Playa", ...(room ? ["Room type", room] : []), "Total price £1,200.00", "7 nights Half Board", "Departing 12 May 2028", ...TAIL].join("\n");

const spec = (): ExtractionSpec =>
  ({
    version: 1,
    constants: { tour_operator: "Acme" },
    fields: {
      accommodation: { from: "text", group: 1, regex: "NOPE (.+)" },
      room_type: { from: "text", group: 1, regex: "NOPE2 (.+)", origin: "picked", pickedAt: "2028-01-01T00:00:00.000Z" },
      no_of_nights: { from: "text", group: 1, regex: "(\\d+) nights", transform: "number" },
      travel_date: { from: "text", group: 1, regex: "Departing (\\d{1,2} \\w+ \\d{4})", transform: "date" },
      sales_price: { from: "text", group: 1, regex: "Total price £([\\d,.]+)", transform: "number" },
    },
  }) as ExtractionSpec;

type Config = Record<string, unknown> & {
  extraction: ExtractionSpec;
  aiEmpty?: Record<string, AiEmptyEntry>;
  repairCandidates?: Record<string, unknown[]>;
  repairedFields?: Record<string, unknown>;
};

const modelSays = (fields: unknown) =>
  create.mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ fields }) } }], usage: { prompt_tokens: 100, completion_tokens: 10 } });
const NOT_STATED = { room_type: null, accommodation: null };
const ROOM = { room_type: { value: "Double Room", evidence: "Double Room" } };

describe("AI-empty streaks through importFromPage (real fallback service)", () => {
  let config: Config;
  let upsert: ReturnType<typeof vi.spyOn>;
  const savedKey = process.env.EMAIL_ENCRYPTION_KEY;

  const importPage = async (n: number, text = page(), urlSuffix = String(n), orgId = "org-" + (n % 2)) => {
    vi.spyOn(scraperService, "resolveByKey").mockImplementation(
      async () => ({ id: "s1", supplierKey: "acme", supplierName: "Acme", config: structuredClone(config), credentials: {} }) as never,
    );
    return scraperService.importFromPage({ url: "https://www.acme.test/deal/" + urlSuffix, title: "Acme deal", text, supplierKey: "acme" }, { orgId: orgId === "" ? null : orgId });
  };
  const streak = (): AiEmptyEntry | undefined => config.aiEmpty?.room_type;
  const logged = (): string => JSON.stringify((console.log as unknown as { mock: { calls: unknown[] } }).mock.calls);

  beforeEach(() => {
    process.env.EMAIL_ENCRYPTION_KEY = "unit-test-secret";
    vi.restoreAllMocks();
    clearFallbackAnswerCache();
    create.mockReset();
    recordAiUsage.mockReset();
    getOpenAI.mockReset();
    getOpenAI.mockReturnValue({ chat: { completions: { create } } });
    checkAiAllowed.mockReset();
    checkAiAllowed.mockResolvedValue({ allowed: true, remaining: null, warnThresholdCrossed: false });
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    config = { extraction: spec(), captureOnly: true, deepLink: { hostIncludes: "acme.test", pathIncludes: "" } } as Config;
    upsert = vi.spyOn(scraperRepository, "upsertRepairCandidates").mockImplementation(async (_id, entries, _repaired, aiEmpty) => {
      if (Object.keys(entries).length > 0) config.repairCandidates = { ...(config.repairCandidates ?? {}), ...entries };
      if (aiEmpty) {
        const next = { ...(config.aiEmpty ?? {}) };
        for (const f of aiEmpty.drop) delete next[f];
        config.aiEmpty = { ...next, ...(aiEmpty.set as Record<string, AiEmptyEntry>) };
      }
    });
    vi.spyOn(scraperRepository, "findArchivedSpec").mockResolvedValue(null);
    vi.spyOn(scraperRepository, "archiveSpec").mockResolvedValue(undefined);
    vi.spyOn(scraperRepository, "mergeConfig").mockResolvedValue(null);
    vi.spyOn(scraperRepository, "update").mockResolvedValue(null);
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.EMAIL_ENCRYPTION_KEY;
    else process.env.EMAIL_ENCRYPTION_KEY = savedKey;
  });

  it("pauses an optional field after answered 'not stated' imports from distinct pages and agencies, then stops asking (one write per import)", async () => {
    modelSays(NOT_STATED);
    for (let n = 1; n < AI_EMPTY_PAUSE_AFTER; n++) {
      await importPage(n);
      expect(streak()).toMatchObject({ streak: n });
      expect(streak()?.pausedUntil).toBeUndefined();
    }
    const before = Date.now();
    await importPage(AI_EMPTY_PAUSE_AFTER);
    expect(streak()?.streak).toBe(AI_EMPTY_PAUSE_AFTER);
    expect(new Set(streak()?.orgKeys).size).toBe(2);
    const until = Date.parse(streak()?.pausedUntil ?? "");
    expect(until).toBeGreaterThanOrEqual(before + AI_EMPTY_PAUSE_DAYS * 86_400_000 - 5_000);
    expect(upsert).toHaveBeenCalledTimes(AI_EMPTY_PAUSE_AFTER); // exactly one write per import
    for (const call of upsert.mock.calls) expect(call).toHaveLength(4);

    // Accommodation is a REQUIRED field the model also said nothing about: it is still asked, never paused.
    create.mockClear();
    await importPage(AI_EMPTY_PAUSE_AFTER + 1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(config.aiEmpty?.accommodation).toBeUndefined();
    const sent = JSON.stringify(create.mock.calls[0][0]);
    expect(sent).not.toContain("- room_type:"); // the paused optional field is simply not planned
    expect(sent).toContain("- accommodation:");
  });

  it("an import with no org (a Deal finder) still asks the AI, skips the agency usage check and meters nothing", async () => {
    modelSays(NOT_STATED);
    await importPage(1, page(), "1", "");
    expect(create).toHaveBeenCalledTimes(1);
    expect(checkAiAllowed).not.toHaveBeenCalled();
    expect(recordAiUsage).not.toHaveBeenCalled();
    // Callers with no agency count together as ONE pseudo-agency, so they alone can never pause or graduate a rule.
    await importPage(2, page(), "2", "");
    expect(streak()?.orgKeys).toHaveLength(1);
  });

  it("one agency alone never pauses a field, however many pages it imports", async () => {
    modelSays(NOT_STATED);
    for (let n = 1; n <= 6; n++) await importPage(n, page(), String(n), "org-solo");
    expect(streak()?.streak).toBe(6);
    expect(streak()?.pausedUntil).toBeUndefined();
    create.mockClear();
    await importPage(7, page(), "7", "org-solo");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("never pauses money / dates / nights / accommodation, even after many answers from many agencies", async () => {
    modelSays({ accommodation: null, sales_price: null, travel_date: null, no_of_nights: null });
    // a page missing price and date so the AI is asked for them
    const bare = ["Welcome to Acme Holidays", "Your holiday", ...TAIL].join("\n");
    for (let n = 1; n <= 8; n++) await importPage(n, bare, String(n), "org-" + (n % 3));
    for (const never of ["accommodation", "sales_price", "travel_date", "no_of_nights"]) expect(config.aiEmpty?.[never]).toBeUndefined();
    expect(create).toHaveBeenCalledTimes(8); // asked every single time
  });

  it("a value the verifier rejects is not an empty answer: no streak", async () => {
    modelSays({ room_type: { value: "Invented Room", evidence: "Invented Room" } });
    for (let n = 1; n <= 4; n++) await importPage(n);
    expect(config.aiEmpty?.room_type).toBeUndefined();
  });

  it("stores hashes only in the streak: no page text, room or raw URL", async () => {
    modelSays(NOT_STATED);
    await importPage(1, page(), "secret-path-123");
    const stored = JSON.stringify(config.aiEmpty);
    expect(stored).not.toContain("secret-path");
    expect(stored).not.toContain("acme.test");
    expect(stored).not.toContain("org-");
    expect(streak()?.pageKeys[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(streak()?.orgKeys?.[0]).toMatch(/^[0-9a-f]{16}$/);
  });

  it("does not count an unavailable AI: no key, a timeout, a bad reply or a usage limit", async () => {
    getOpenAI.mockImplementation(() => {
      throw new Error("OpenAI API key is not configured");
    });
    await importPage(1);
    create.mockRejectedValue(new Error("Request timed out."));
    getOpenAI.mockReturnValue({ chat: { completions: { create } } });
    await importPage(2);
    create.mockReset();
    create.mockResolvedValue({ choices: [{ message: { content: "not json" } }] });
    await importPage(3);
    checkAiAllowed.mockResolvedValue({ allowed: false, remaining: 0, warnThresholdCrossed: true });
    modelSays(NOT_STATED);
    await importPage(4);
    expect(upsert).not.toHaveBeenCalled();
    expect(config.aiEmpty).toBeUndefined();
  });

  it("counts the same page replayed from the cache once, spends nothing on the replay, and logs cache=hit", async () => {
    modelSays(NOT_STATED);
    await importPage(1, page(), "same");
    await importPage(1, page(), "same");
    await importPage(1, page(), "same");
    expect(create).toHaveBeenCalledTimes(1);
    expect(recordAiUsage).toHaveBeenCalledTimes(1);
    expect(streak()).toMatchObject({ streak: 1 });
    expect(logged()).toContain("cache=miss");
    expect(logged()).toContain("cache=hit");
  });

  it("still verifies a cached answer: a replayed value that is not on the page is dropped", async () => {
    modelSays({ accommodation: { value: "Hotel Invented", evidence: "Hotel Invented" } });
    const first = await importPage(1, page(), "same");
    const second = await importPage(1, page(), "same");
    expect(create).toHaveBeenCalledTimes(1);
    expect(first.quote.accommodation).toBe("");
    expect(second.quote.accommodation).toBe("");
    expect(second.aiFilled).toEqual([]);
  });

  it("resets the streak when the AI returns a verified value", async () => {
    modelSays(NOT_STATED);
    await importPage(1);
    await importPage(2);
    expect(streak()?.streak).toBe(2);
    modelSays(ROOM);
    const read = await importPage(3, page("Double Room"));
    expect(read.aiFilled).toContain("room_type");
    expect(streak()).toBeUndefined();
  });

  it("asks again once the pause has expired, and starts the count from one", async () => {
    config.aiEmpty = {
      room_type: { streak: AI_EMPTY_PAUSE_AFTER, pageKeys: ["a", "b", "c"], orgKeys: ["x", "y"], lastAt: "2028-01-01T00:00:00.000Z", pausedUntil: new Date(Date.now() - 1000).toISOString() },
    };
    modelSays(NOT_STATED);
    await importPage(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(streak()?.streak).toBe(1);
    expect(streak()?.pausedUntil).toBeUndefined();
  });

  it("never pauses a field with pending repair candidates, nor one with an auto-repair entry (even with a stale pause)", async () => {
    const paused = { streak: 5, pageKeys: ["a", "b"], orgKeys: ["x", "y"], lastAt: "2028-01-01T00:00:00.000Z", pausedUntil: new Date(Date.now() + 86_400_000).toISOString() };
    config.aiEmpty = { room_type: paused };
    config.repairCandidates = { room_type: [{ rule: { regex: "x" }, strategy: "s", confirmations: 1, misses: 0, captureKeys: ["c"], orgKeys: ["o"], firstSeenAt: "t", lastSeenAt: "t" }] };
    modelSays(NOT_STATED);
    await importPage(1);
    expect(create).toHaveBeenCalledTimes(1); // asked despite the stale pause

    create.mockClear();
    clearFallbackAnswerCache();
    config.repairCandidates = {};
    config.extraction.fields.room_type = { from: "text", group: 1, regex: "Room type\\s*\\n+([^\\n]+)", origin: "ai-repaired" };
    config.repairedFields = { room_type: { promotedAt: "2028-01-01T00:00:00.000Z", failures: 0, successes: 0, previousRule: null, probation: true } };
    await importPage(2, page("Double Room"));
    expect(create).toHaveBeenCalledTimes(1);
  });
});
