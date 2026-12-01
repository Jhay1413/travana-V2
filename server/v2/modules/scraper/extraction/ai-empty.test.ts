import { describe, expect, it } from "vitest";
import {
  AI_EMPTY_MIN_ORGS,
  AI_EMPTY_MIN_PAGES,
  AI_EMPTY_PAUSE_AFTER,
  AI_EMPTY_PAUSE_DAYS,
  MAX_AI_EMPTY_PAGE_KEYS,
  PAUSABLE_FIELDS,
  pausedAiFields,
  updateAiEmpty,
  type FallbackAiStatus,
} from "./ai-empty";
import type { AiEmptyState, ExtractionSpec } from "./extraction.types";
import { planAiFallback } from "./fallback-plan";
import type { ScrapedQuoteJson } from "../../easyjet/easyjet.types";

// The plan's required fields (fallback-plan.ts REQUIRED): none of them may ever be pausable.
const HOLIDAY_REQUIRED_FIELDS = ["accommodation", "no_of_nights", "travel_date"];
const CRUISE_REQUIRED_FIELDS = ["cruise_line", "ship_name", "travel_date"];
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.parse("2028-03-01T10:00:00.000Z");
const at = (ms: number): string => new Date(ms).toISOString();

// Runs one import's worth of bookkeeping and applies it to the stored state, like the repository does.
// By default every planned field that is not verified was "not stated" by the model.
function step(
  state: AiEmptyState,
  over: { planned?: string[]; exempt?: string[]; verified?: string[]; notStated?: string[]; status?: FallbackAiStatus | null; page?: string; org?: string; now?: string } = {},
): AiEmptyState {
  const planned = over.planned ?? ["resort"];
  const verified = over.verified ?? [];
  const update = updateAiEmpty({
    state,
    planned,
    exempt: new Set(over.exempt ?? []),
    verified: new Set(verified),
    notStated: new Set(over.notStated ?? planned.filter((f) => !verified.includes(f))),
    status: over.status === undefined ? "answered" : over.status,
    pageKey: over.page ?? "p1",
    orgKey: over.org ?? "o1",
    now: over.now ?? at(T0),
  });
  const next: AiEmptyState = { ...state, ...update.set };
  for (const f of update.drop) delete next[f];
  return next;
}
// Three answered "not stated" imports from two agencies on three pages: the minimum that pauses.
const pauseIt = (s: AiEmptyState = {}): AiEmptyState =>
  step(step(step(s, { page: "p1", org: "o1" }), { page: "p2", org: "o2" }), { page: "p3", org: "o1" });

describe("AI-empty streaks", () => {
  it("exports the tunables with the agreed values", () => {
    expect(AI_EMPTY_PAUSE_AFTER).toBe(3);
    expect(AI_EMPTY_MIN_PAGES).toBe(2);
    expect(AI_EMPTY_MIN_ORGS).toBe(2);
    expect(AI_EMPTY_PAUSE_DAYS).toBe(14);
  });

  it("only optional fields can ever be paused: never money, dates, nights, accommodation, cruise line, ship, nor a required field", () => {
    for (const never of ["sales_price", "price_per_person", "travel_date", "cruise_date", "no_of_nights", "accommodation", "cruise_line", "ship_name"]) {
      expect(PAUSABLE_FIELDS).not.toContain(never);
      let s: AiEmptyState = {};
      for (let i = 0; i < 6; i++) s = step(s, { planned: [never], page: "p" + i, org: "o" + (i % 3) });
      expect(s).toEqual({}); // nothing is even counted, so nothing can pause
    }
    expect([...PAUSABLE_FIELDS].sort()).toEqual(["board_basis", "cabin_type", "country", "cruise_title", "debarkation", "destination", "embarkation", "resort", "room_type"]);
    for (const required of [...HOLIDAY_REQUIRED_FIELDS, ...CRUISE_REQUIRED_FIELDS]) expect(PAUSABLE_FIELDS).not.toContain(required);
  });

  it("pauses at the threshold across enough distinct pages AND agencies", () => {
    let s: AiEmptyState = {};
    s = step(s, { page: "p1", org: "o1" });
    expect(s.resort).toMatchObject({ streak: 1, pageKeys: ["p1"], orgKeys: ["o1"] });
    s = step(s, { page: "p2", org: "o2" });
    expect(s.resort.pausedUntil).toBeUndefined();
    s = step(s, { page: "p3", org: "o1" });
    expect(s.resort.streak).toBe(AI_EMPTY_PAUSE_AFTER);
    expect(s.resort.pausedUntil).toBe(at(T0 + AI_EMPTY_PAUSE_DAYS * DAY));
    expect(pausedAiFields(s, T0)).toEqual(["resort"]);
  });

  it("one agency alone can never pause a field, however many pages and answers", () => {
    let s: AiEmptyState = {};
    for (let i = 0; i < 8; i++) s = step(s, { page: "p" + i, org: "only" });
    expect(s.resort.streak).toBe(8);
    expect(s.resort.pausedUntil).toBeUndefined();
    s = step(s, { page: "p9", org: "second" });
    expect(s.resort.pausedUntil).toBeDefined();
  });

  it("does not pause on one page alone even from two agencies", () => {
    let s: AiEmptyState = {};
    for (let i = 0; i < 6; i++) s = step(s, { page: "only", org: "o" + (i % 2), status: "answered" });
    expect(s.resort.pausedUntil).toBeUndefined();
    s = step(s, { page: "other", org: "o1" });
    expect(s.resort.pausedUntil).toBeDefined();
  });

  it("a value the verifier REJECTED is not an empty answer: it neither counts nor resets", () => {
    let s = step({}, { page: "p1" });
    const before = structuredClone(s);
    s = step(s, { page: "p2", org: "o2", notStated: [], verified: [] }); // answered with a value that failed verification
    expect(s).toEqual(before);
    for (let i = 0; i < 5; i++) s = step(s, { page: "r" + i, org: "o2", notStated: [], verified: [] });
    expect(s).toEqual(before);
  });

  it("does not count an unavailable AI (no key, usage limit, timeout, error) or a not-asked import", () => {
    let s: AiEmptyState = {};
    s = step(s, { status: "unavailable" });
    s = step(s, { status: null });
    expect(s).toEqual({});
    s = step(s, { page: "p1" });
    const before = structuredClone(s);
    expect(step(s, { status: "unavailable", page: "p2", org: "o2" })).toEqual(before);
  });

  it("counts a cache hit once per page: the same page replayed from the cache is not a new miss", () => {
    let s: AiEmptyState = {};
    s = step(s, { page: "p1", status: "answered" });
    s = step(s, { page: "p1", status: "cached" });
    s = step(s, { page: "p1", status: "cached" });
    expect(s.resort).toMatchObject({ streak: 1, pageKeys: ["p1"] });
    s = step(s, { page: "p2", status: "cached" });
    expect(s.resort.streak).toBe(2);
  });

  it("resets the streak (and any pause) on a verified value", () => {
    let s = pauseIt();
    expect(s.resort.pausedUntil).toBeDefined();
    s = step(s, { page: "p4", verified: ["resort"] });
    expect(s.resort).toBeUndefined();
  });

  it("starts over after the pause expires: three more empty answers are needed", () => {
    let s = pauseIt();
    const after = T0 + (AI_EMPTY_PAUSE_DAYS + 1) * DAY;
    expect(pausedAiFields(s, after)).toEqual([]);
    s = step(s, { page: "p4", now: at(after) });
    expect(s.resort).toMatchObject({ streak: 1, pageKeys: ["p4"], orgKeys: ["o1"] });
    expect(s.resort.pausedUntil).toBeUndefined();
  });

  it("exempts fields on probation / auto-repaired / with pending candidates and never counts them", () => {
    const s = step({}, { planned: ["resort", "room_type"], exempt: ["room_type"] });
    expect(Object.keys(s)).toEqual(["resort"]);
  });

  it("tracks fields independently", () => {
    let s = step({}, { planned: ["resort", "room_type"], verified: ["room_type"] });
    expect(Object.keys(s)).toEqual(["resort"]);
    s = step(s, { planned: ["resort", "room_type"], page: "p2", org: "o2" });
    expect(s.resort.streak).toBe(2);
    expect(s.room_type.streak).toBe(1);
  });

  it("keeps page and org keys capped", () => {
    let s: AiEmptyState = {};
    for (let i = 0; i < MAX_AI_EMPTY_PAGE_KEYS + 5; i++) s = step(s, { page: "page-" + i, org: "org-" + i });
    expect(s.resort.pageKeys).toHaveLength(MAX_AI_EMPTY_PAGE_KEYS);
    expect(s.resort.orgKeys).toHaveLength(10);
  });

  it("ignores junk stored state, and never reports a non-pausable field as paused even if the config says so", () => {
    expect(pausedAiFields(undefined, T0)).toEqual([]);
    expect(pausedAiFields({ x: { streak: "3" } } as unknown as AiEmptyState, T0)).toEqual([]);
    const forged: AiEmptyState = {
      sales_price: { streak: 9, pageKeys: ["a"], lastAt: "t", pausedUntil: at(T0 + DAY) },
      resort: { streak: 9, pageKeys: ["a"], lastAt: "t", pausedUntil: at(T0 + DAY) },
    };
    expect(pausedAiFields(forged, T0)).toEqual(["resort"]);
    expect(step({ resort: "junk" } as unknown as AiEmptyState).resort.streak).toBe(1);
  });
});

describe("planAiFallback with paused fields", () => {
  const quote = { tour_operator: "Acme", no_of_nights: 0, accommodation: "", travel_date: "", resort: "" } as unknown as ScrapedQuoteJson;
  const spec: ExtractionSpec = { version: 1, fields: { resort: { from: "text", regex: "NOPE (.+)", group: 1, origin: "picked" } } };
  const validation = { level: "warn" as const, issues: [{ code: "PICKED_FIELD_MISSED", level: "warn" as const, field: "resort", message: "m" }] };

  it("does not target a paused field, but still targets the others", () => {
    expect(planAiFallback(quote, validation, spec).fields).toContain("resort");
    const plan = planAiFallback(quote, validation, spec, undefined, undefined, undefined, ["resort"]);
    expect(plan.fields).not.toContain("resort");
    expect(plan.fields).toContain("accommodation");
  });

  it("never pauses a shadow field", () => {
    const filled = { ...quote, resort: "Playa" } as unknown as ScrapedQuoteJson;
    const plan = planAiFallback(filled, { level: "ok", issues: [] }, { version: 1, fields: {} }, undefined, undefined, ["resort"], ["resort"]);
    expect(plan.shadow).toEqual(["resort"]);
  });
});
