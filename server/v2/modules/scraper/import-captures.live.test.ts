import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// LIVE HARNESS, not a spec. Skipped unless RUN_LIVE_IMPORT=1.
//
// Runs every bookmarklet capture (*.TXT, JSON) in scrape-folder/ (or LIVE_IMPORT_DIR) through the REAL
// scraperService.importFromPage, including the real OpenAI calls when OPENAI_API_KEY is set. Only these
// seams are replaced: the database module (never connects), the supplier repository (in-memory, seeded
// from scripts/seed-data/supplier-scrapers.ts), the usage service (always allowed, calls captured) and the
// encryption helpers (fixed test key). Results: <dir>/_results/<name>.result.json and REPORT.md.
// It never reads or prints any environment value other than whether OPENAI_API_KEY is present.

const ENABLED = process.env.RUN_LIVE_IMPORT === "1";

interface UsageCall {
  feature: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
}
interface Trace {
  plans: { packageType: string; fields: string[]; itinerary: boolean; shadow: string[] }[];
  slices: { contentLength: number; itineraryWindowLength: number; content: string }[];
  raw: Record<string, { value?: unknown; evidence?: unknown } | null>[];
  verified: { fields: Record<string, unknown>; rejected: { field: string; reason: string }[] }[];
  usage: UsageCall[];
  aiAttempts: Record<string, number>;
  // Per fallback call: what the service really did ('answered' = model asked, 'cached' = identical earlier answer replayed, 'unavailable' = no AI).
  fallbackStatus: string[];
  logs: string[];
}

const trace = vi.hoisted(
  (): Trace => ({ plans: [], slices: [], raw: [], verified: [], usage: [], aiAttempts: {}, fallbackStatus: [], logs: [] }),
);

// No Postgres, ever, even when DATABASE_URL is present.
vi.mock("../../config/database", () => {
  const refuse = (): never => {
    throw new Error("live-import harness: database access is blocked");
  };
  const blocked = new Proxy({}, { get: refuse, apply: refuse }) as object;
  return { db: blocked, pool: blocked, warmPool: async () => undefined };
});
vi.mock("../../config/session-database", () => ({}));

vi.mock("../../utils/encryption", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../utils/encryption")>();
  return {
    ...actual,
    deriveSubkey: () => Buffer.alloc(32, 7),
    encrypt: (s: string) => `enc:${s}`,
    decrypt: (s: string) => (s.startsWith("enc:") ? s.slice(4) : s),
  };
});

vi.mock("../usage/usage.service", () => ({
  usageService: {
    checkAiAllowed: async () => ({ allowed: true, remaining: null, warnThresholdCrossed: false }),
    recordAiUsage: async (i: {
      feature: string;
      model: string;
      usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
    }) => {
      trace.usage.push({
        feature: i.feature,
        model: i.model,
        promptTokens: i.usage.promptTokens ?? null,
        completionTokens: i.usage.completionTokens ?? null,
        totalTokens: i.usage.totalTokens ?? null,
      });
    },
  },
}));

// Pass-through wrappers so the real functions run but each call is observed.
vi.mock("./extraction/fallback-plan", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./extraction/fallback-plan")>();
  return {
    ...actual,
    planAiFallback: (...args: Parameters<typeof actual.planAiFallback>) => {
      const plan = actual.planAiFallback(...args);
      trace.plans.push({ packageType: plan.packageType, fields: [...plan.fields], itinerary: plan.itinerary, shadow: [...(plan.shadow ?? [])] });
      return plan;
    },
  };
});
vi.mock("./extraction/capture-slice", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./extraction/capture-slice")>();
  return {
    ...actual,
    buildFallbackSlice: (...args: Parameters<typeof actual.buildFallbackSlice>) => {
      const slice = actual.buildFallbackSlice(...args);
      trace.slices.push({ contentLength: slice.content.length, itineraryWindowLength: slice.itineraryWindow.length, content: slice.content });
      return slice;
    },
  };
});
vi.mock("./extraction/fallback-verify", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./extraction/fallback-verify")>();
  return {
    ...actual,
    verifyFallbackFields: (...args: Parameters<typeof actual.verifyFallbackFields>) => {
      const out = actual.verifyFallbackFields(...args);
      trace.verified.push({ fields: { ...out.fields }, rejected: out.rejected.map((r) => ({ field: r.field, reason: r.reason })) });
      return out;
    },
  };
});

import { scraperService, type ImportPageInput } from "./scraper.service";
import { scraperRepository } from "./scraper.repository";
import { clearFallbackAnswerCache, extractionFallbackAiService } from "./extraction/extraction-fallback-ai.service";
import { extractionAiService } from "./extraction/extraction-ai.service";
import { flightExtractionAiService } from "./extraction/flight-extraction-ai.service";
import { itineraryExtractionAiService } from "./extraction/itinerary-extraction-ai.service";
import { supplierScraperSeed } from "../../../../scripts/seed-data/supplier-scrapers";
import type { SupplierScraper, SupplierSpecArchive, InsertSupplierScraper } from "@shared/schema";
import type { ScrapedQuoteJson } from "../easyjet/easyjet.types";
import type { ExtractionSpec } from "./extraction/extraction.types";
import type { ValidationResult } from "./extraction/extraction.validate";

type Json = Record<string, unknown>;
type Cfg = Json & { extraction?: ExtractionSpec; repairCandidates?: Record<string, unknown[]>; repairedFields?: Json; aiEmpty?: Json };

const clone = <T>(v: T): T => structuredClone(v);

// ─── In-memory repository ────────────────────────────────────────────────────
const rows = new Map<string, SupplierScraper>();
const archive = new Map<string, SupplierSpecArchive>();
const generatedFor = new Set<string>();
let idSeq = 0;

function seedRows(): void {
  rows.clear();
  archive.clear();
  for (const s of supplierScraperSeed) {
    const id = `seed-${++idSeq}`;
    rows.set(id, {
      id,
      tour_operator_id: null,
      supplier_key: s.supplierKey,
      supplier_name: s.supplierName,
      adapter_type: s.adapterType,
      encrypted_credentials: null,
      config: clone(s.config) as unknown,
      session_state: null,
      session_saved_at: null,
      is_active: s.isActive,
      created_by_user_id: null,
      created_at: new Date(),
      updated_at: new Date(),
    } as SupplierScraper);
  }
}

const cfgOf = (row: SupplierScraper): Cfg => (row.config ?? {}) as Cfg;
const copy = (row: SupplierScraper | undefined): SupplierScraper | null => (row ? clone(row) : null);
const fieldsOf = (row: SupplierScraper): Record<string, unknown> | null => {
  const f = cfgOf(row).extraction?.fields;
  return f && typeof f === "object" ? (f as Record<string, unknown>) : null;
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function installRepository(): void {
  const r = scraperRepository;
  vi.spyOn(r, "findAll").mockImplementation(async () => [...rows.values()].map((x) => clone(x)));
  vi.spyOn(r, "findAllActive").mockImplementation(async () => [...rows.values()].filter((x) => x.is_active).map((x) => clone(x)));
  vi.spyOn(r, "findById").mockImplementation(async (id) => copy(rows.get(id)));
  vi.spyOn(r, "findBySupplierKey").mockImplementation(async (key) => copy([...rows.values()].find((x) => x.supplier_key === key)));
  vi.spyOn(r, "create").mockImplementation(async (data: InsertSupplierScraper) => {
    const id = `new-${++idSeq}`;
    const row = {
      id,
      tour_operator_id: null,
      encrypted_credentials: null,
      session_state: null,
      session_saved_at: null,
      is_active: true,
      created_by_user_id: null,
      created_at: new Date(),
      updated_at: new Date(),
      adapter_type: "dom",
      ...data,
      config: clone(data.config ?? {}),
    } as SupplierScraper;
    rows.set(id, row);
    return clone(row);
  });
  vi.spyOn(r, "update").mockImplementation(async (id, data) => {
    const row = rows.get(id);
    if (!row) return null;
    const next = { ...row, ...clone(data), updated_at: new Date() } as SupplierScraper;
    rows.set(id, next);
    return clone(next);
  });
  vi.spyOn(r, "mergeConfig").mockImplementation(async (id, patch) => {
    const row = rows.get(id);
    if (!row) return null;
    const next = { ...row, config: { ...cfgOf(row), ...clone(patch) }, updated_at: new Date() } as SupplierScraper;
    rows.set(id, next);
    return clone(next);
  });
  vi.spyOn(r, "upsertRepairCandidates").mockImplementation(async (id, entries, repaired, aiEmpty) => {
    const row = rows.get(id);
    if (!row) return;
    const cfg = clone(cfgOf(row));
    if (aiEmpty && (Object.keys(aiEmpty.set).length > 0 || aiEmpty.drop.length > 0)) {
      const next = { ...(cfg.aiEmpty ?? {}) };
      for (const f of aiEmpty.drop) delete next[f];
      cfg.aiEmpty = { ...next, ...clone(aiEmpty.set) };
    }
    if (Object.keys(entries).length > 0) cfg.repairCandidates = { ...(cfg.repairCandidates ?? {}), ...clone(entries) };
    if (repaired && (Object.keys(repaired.set).length > 0 || repaired.drop.length > 0)) {
      const next = { ...(cfg.repairedFields ?? {}) };
      for (const f of repaired.drop) delete next[f];
      cfg.repairedFields = { ...next, ...clone(repaired.set) };
    }
    rows.set(id, { ...row, config: cfg } as SupplierScraper);
  });
  vi.spyOn(r, "promoteRepairedRule").mockImplementation(async (id, a) => {
    const row = rows.get(id);
    if (!row) return false;
    const fields = fieldsOf(row);
    // A backup attaches behind the live pick (guarded on the pick being unchanged); otherwise the rule is replaced.
    if (!fields || !same(fields[a.field], a.asBackup ? a.livePick : a.previousRule)) return false;
    const cfg = clone(cfgOf(row));
    const target = cfg.extraction!.fields as Record<string, unknown>;
    target[a.field] = a.asBackup ? { ...(target[a.field] as Json), backup: clone(a.rule) } : clone(a.rule);
    cfg.repairedFields = {
      ...(cfg.repairedFields ?? {}),
      [a.field]: { promotedAt: a.promotedAt, failures: 0, successes: 0, previousRule: a.asBackup ? null : (a.previousRule ?? null), ...(a.asBackup ? { asBackup: true } : {}), failurePages: [], failureOrgs: [], probation: true, agreements: 0, agreementPages: [], shadowRuns: 0 },
    };
    const { [a.field]: _gone, ...rest } = cfg.repairCandidates ?? {};
    cfg.repairCandidates = rest;
    cfg.specNeedsReview = true;
    rows.set(id, { ...row, config: cfg, updated_at: new Date() } as SupplierScraper);
    return true;
  });
  vi.spyOn(r, "rollbackRepairedRule").mockImplementation(async (id, a) => {
    const row = rows.get(id);
    if (!row) return false;
    const fields = fieldsOf(row);
    if (!fields || !same(fields[a.field], a.liveRule)) return false;
    const cfg = clone(cfgOf(row));
    const target = cfg.extraction!.fields as Record<string, unknown>;
    if (a.asBackup) {
      const { backup: _backup, ...pick } = target[a.field] as Json;
      target[a.field] = pick;
    } else if (a.previousRule == null) delete target[a.field];
    else target[a.field] = clone(a.previousRule);
    const { [a.field]: _gone, ...rest } = (cfg.repairedFields ?? {}) as Json;
    cfg.repairedFields = rest;
    if (a.rejections) cfg.repairRejected = { ...((cfg.repairRejected as Json) ?? {}), [a.field]: clone(a.rejections) };
    if (a.rollbacks) cfg.repairRollbacks = { ...((cfg.repairRollbacks as Json) ?? {}), [a.field]: clone(a.rollbacks) };
    cfg.specNeedsReview = true;
    rows.set(id, { ...row, config: cfg, updated_at: new Date() } as SupplierScraper);
    return true;
  });
  vi.spyOn(r, "remove").mockImplementation(async (id) => {
    rows.delete(id);
  });
  vi.spyOn(r, "findArchivedSpec").mockImplementation(async (host) => (host ? (archive.get(host) ? clone(archive.get(host)!) : null) : null));
  vi.spyOn(r, "archiveSpec").mockImplementation(async (d) => {
    if (!d.hostIncludes || !d.extraction) return;
    archive.set(d.hostIncludes, {
      id: `arch-${++idSeq}`,
      host_includes: d.hostIncludes,
      supplier_key: d.supplierKey,
      extraction: clone(d.extraction),
      approved: d.approved,
      archived_at: new Date(),
    } as SupplierSpecArchive);
  });
}

// ─── Observers on the real AI entry points (pass-through) ───────────────────
function installObservers(): void {
  const count = (k: string): void => {
    trace.aiAttempts[k] = (trace.aiAttempts[k] ?? 0) + 1;
  };
  const f = extractionFallbackAiService.extractFields.bind(extractionFallbackAiService);
  vi.spyOn(extractionFallbackAiService, "extractFields").mockImplementation(async (...args) => {
    count("extractFields");
    const out = await f(...args);
    trace.raw.push(clone(out) as Trace["raw"][number]);
    trace.fallbackStatus.push(args[2].report?.status ?? "unreported");
    return out;
  });
  const g = extractionAiService.generateSpecFromDom.bind(extractionAiService);
  vi.spyOn(extractionAiService, "generateSpecFromDom").mockImplementation(async (...args) => {
    count("generateSpecFromDom");
    return g(...args);
  });
  const q = flightExtractionAiService.refineQuoteFlights.bind(flightExtractionAiService);
  vi.spyOn(flightExtractionAiService, "refineQuoteFlights").mockImplementation(async (...args) => {
    const out = await q(...args);
    if (out) count("refineQuoteFlights(changed)");
    return out;
  });
  const d = flightExtractionAiService.refineDirectionFlights.bind(flightExtractionAiService);
  vi.spyOn(flightExtractionAiService, "refineDirectionFlights").mockImplementation(async (...args) => {
    const out = await d(...args);
    if (out) count("refineDirectionFlights(changed)");
    return out;
  });
  const i = itineraryExtractionAiService.extractItineraryFromSection.bind(itineraryExtractionAiService);
  vi.spyOn(itineraryExtractionAiService, "extractItineraryFromSection").mockImplementation(async (...args) => {
    count("extractItineraryFromSection");
    return i(...args);
  });
  const ri = itineraryExtractionAiService.refineQuoteItinerary.bind(itineraryExtractionAiService);
  vi.spyOn(itineraryExtractionAiService, "refineQuoteItinerary").mockImplementation(async (...args) => {
    const out = await ri(...args);
    if (out) count("refineQuoteItinerary(changed)");
    return out;
  });
}

// ─── Capture handling ────────────────────────────────────────────────────────
interface Capture extends Json {
  url: string;
  text: string;
}
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const strArr = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
const len = (v: unknown): number => (typeof v === "string" ? v.length : 0);

function toInput(c: Capture): ImportPageInput {
  const input: ImportPageInput = { url: c.url, text: c.text };
  if (str(c.title) !== undefined) input.title = str(c.title);
  const images = strArr(c.images);
  if (images) input.images = images;
  const ctx = strArr(c.imageContexts);
  if (ctx) input.imageContexts = ctx;
  const headings = strArr(c.headings);
  if (headings) input.headings = headings;
  if (str(c.flightsText) !== undefined) input.flightsText = str(c.flightsText);
  if (str(c.deepText) !== undefined) input.deepText = str(c.deepText);
  if (c.apiJson !== undefined) input.apiJson = c.apiJson;
  return input;
}

function captureFacts(c: Capture): Json {
  let hostPath = "invalid-url";
  try {
    const u = new URL(c.url);
    hostPath = u.hostname + u.pathname;
  } catch {
    /* keep */
  }
  let apiJson = 0;
  try {
    apiJson = c.apiJson === undefined ? 0 : (JSON.stringify(c.apiJson)?.length ?? 0);
  } catch {
    apiJson = -1;
  }
  const version = c.bookmarkletVersion ?? c.version ?? c.captureVersion ?? c.bookmarklet ?? c.v ?? null;
  return { hostPath, textLength: len(c.text), deepTextLength: len(c.deepText), flightsTextLength: len(c.flightsText), apiJsonLength: apiJson, bookmarkletVersion: version };
}

const SUMMARY_KEYS = [
  "tour_operator", "accommodation", "cruise_line", "ship_name", "cruise_title", "country", "destination", "resort", "board_basis",
  "room_type", "cabin_type", "travel_date", "cruise_date", "no_of_nights", "adults", "children", "infants", "sales_price", "price_per_person", "currency",
] as const;

function summarise(q: ScrapedQuoteJson): Json {
  const rec = q as unknown as Json;
  const out: Json = { package_type: q.cruise_line || q.ship_name ? "cruise" : "package-holiday" };
  for (const k of SUMMARY_KEYS) out[k] = rec[k] ?? null;
  out.flights = (q.flights ?? []).map(
    (l) => `${l.flight_type}: ${l.departing_airport} (${l.departing_airport_name}) -> ${l.arrival_airport} (${l.arrival_airport_name}) | dep ${l.departure_date_time} | arr ${l.arrival_date_time} | ${l.flight_number}`,
  );
  out.itinerary_days = q.itinerary?.length ?? 0;
  out.images = { hotel: q.hotel_images?.length ?? 0, room: q.room_images?.length ?? 0 };
  return out;
}

function message(r: Awaited<ReturnType<typeof scraperService.importFromPage>>): string {
  const base = r.created
    ? `Created supplier "${r.supplierName}" from this page and generated its extraction spec`
    : r.specRestored
      ? `Reused the saved extraction spec for "${r.supplierName}"`
      : r.specGenerated
        ? `Learned an extraction spec for "${r.supplierName}" from this page`
        : r.specNeedsReview
          ? `Imported from ${r.supplierName} using an UNAPPROVED extraction spec`
          : `Imported deal from ${r.supplierName}`;
  const ai = r.aiFilled.length ? `${base}. Some fields were read by AI from the page - check them.` : base;
  return r.notes.reduce((text, note) => `${text.replace(/\.$/, "")}. ${note}`, ai);
}

const quoteSig = (q: ScrapedQuoteJson): Json => {
  const { scraped_at: _t, ...rest } = q as unknown as Json;
  return rest;
};

function configSnapshot(key: string): Json | null {
  const row = [...rows.values()].find((x) => x.supplier_key === key);
  if (!row) return null;
  const cfg = cfgOf(row);
  const ex = cfg.extraction;
  return {
    supplierKey: key,
    hasSpec: !!ex,
    specFieldRules: ex ? Object.keys(ex.fields ?? {}).length : 0,
    specPackageType: ex?.packageType ?? null,
    specHasWait: !!ex?.wait,
    specNeedsReview: cfg.specNeedsReview === true,
    specGeneratedInThisRun: generatedFor.has(key),
    repairCandidates: cfg.repairCandidates ?? {},
    repairedFields: cfg.repairedFields ?? {},
    repairRejected: cfg.repairRejected ?? {},
    repairRollbacks: cfg.repairRollbacks ?? {},
    aiEmpty: cfg.aiEmpty ?? {},
  };
}

function resetTrace(): void {
  trace.plans = [];
  trace.slices = [];
  trace.raw = [];
  trace.verified = [];
  trace.usage = [];
  trace.aiAttempts = {};
  trace.fallbackStatus = [];
  trace.logs = [];
}

interface PassResult extends Json {
  ok: boolean;
}

async function runPass(input: ImportPageInput): Promise<{ pass: PassResult; quote?: ScrapedQuoteJson }> {
  resetTrace();
  const started = Date.now();
  const scope = { orgId: "live-import-org", branchId: null, orgRole: "org_admin", orgRoles: ["org_admin"], userId: "live-import-user", branchType: null, ownsHomeworkerBranch: false } as never;
  try {
    const r = await scraperService.importFromPage(input, scope, "live-import-user");
    const wallMs = Date.now() - started;
    if (r.specGenerated) generatedFor.add(r.supplierKey);
    const cfg = configSnapshot(r.supplierKey);
    const validation: ValidationResult = r.validation;
    const sum = (k: "promptTokens" | "completionTokens" | "totalTokens"): number => trace.usage.reduce((n, u) => n + (u[k] ?? 0), 0);
    const byFeature: Record<string, number> = {};
    for (const u of trace.usage) byFeature[u.feature] = (byFeature[u.feature] ?? 0) + 1;
    return {
      quote: r.quote,
      pass: {
        ok: true,
        wallMs,
        supplierKey: r.supplierKey,
        supplierName: r.supplierName,
        created: r.created,
        specExisted: !r.specGenerated,
        specGenerated: r.specGenerated,
        specRestored: r.specRestored,
        specNeedsReview: r.specNeedsReview,
        generatedSpec: r.specGenerated && cfg ? { fieldRules: cfg.specFieldRules, packageType: cfg.specPackageType, waitKept: cfg.specHasWait } : null,
        message: message(r),
        aiFilled: r.aiFilled,
        validation: { level: validation.level, issues: validation.issues.map((i) => ({ code: i.code, level: i.level, field: i.field ?? null, message: i.message })) },
        summary: summarise(r.quote),
        quote: r.quote,
        fallback: {
          plans: trace.plans,
          sliceLengths: trace.slices.map((s) => ({ content: s.contentLength, itineraryWindow: s.itineraryWindowLength })),
          modelAnsweredFields: trace.raw.map((o) => Object.entries(o).filter(([, v]) => v != null).map(([k]) => k)),
          answerSource: trace.fallbackStatus, // per call: answered (model asked) / cached (replayed, no model call, no usage) / unavailable
          cacheHit: trace.fallbackStatus.map((st) => st === "cached"),
          modelRaw: trace.raw,
          verifiedFields: trace.verified.map((v) => v.fields),
          rejected: trace.verified.map((v) => v.rejected),
          sliceTexts: trace.slices.map((s) => s.content),
        },
        ai: {
          keyPresent: Boolean(process.env.OPENAI_API_KEY),
          usageCalls: trace.usage.length,
          byFeature,
          promptTokens: sum("promptTokens"),
          completionTokens: sum("completionTokens"),
          totalTokens: sum("totalTokens"),
          attempts: trace.aiAttempts,
          calls: trace.usage,
        },
        configAfter: cfg,
        logs: trace.logs,
      },
    };
  } catch (err) {
    const error = err instanceof Error ? `${err.name}: ${err.message}` : "unknown error";
    // Without a key a supplier that still needs a spec cannot be imported: spec generation throws.
    // That is the product's behaviour, recorded as an outcome rather than a harness failure.
    const aiUnavailableBlocked = !process.env.OPENAI_API_KEY && error.includes("OpenAI API key is not configured");
    return { pass: { ok: false, aiUnavailableBlocked, wallMs: Date.now() - started, error, logs: trace.logs, ai: { attempts: trace.aiAttempts } } };
  }
}

function diffPasses(first: PassResult, second: PassResult, q1?: ScrapedQuoteJson, q2?: ScrapedQuoteJson): Json {
  if (!first.ok || !second.ok || !q1 || !q2) return { comparable: false };
  const a = quoteSig(q1);
  const b = quoteSig(q2);
  const changedQuoteFields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !same(a[k], b[k]));
  const cands = (p: PassResult): Record<string, number> =>
    Object.fromEntries(Object.entries(((p.configAfter as Json | null)?.repairCandidates ?? {}) as Record<string, unknown[]>).map(([k, v]) => [k, v.length]));
  const ai = (p: PassResult): Json => p.ai as Json;
  return {
    comparable: true,
    changedQuoteFields,
    specGeneratedFirst: first.specGenerated,
    specGeneratedSecond: second.specGenerated,
    aiFilledFirst: first.aiFilled,
    aiFilledSecond: second.aiFilled,
    aiCallsFirst: ai(first).usageCalls,
    aiCallsSecond: ai(second).usageCalls,
    aiAttemptsFirst: ai(first).attempts,
    aiAttemptsSecond: ai(second).attempts,
    repairCandidateCountsAfterFirst: cands(first),
    repairCandidateCountsAfterSecond: cands(second),
    repairedFieldsAfterSecond: Object.keys(((second.configAfter as Json | null)?.repairedFields ?? {}) as Json),
    answerSourceFirst: (first.fallback as Json).answerSource,
    answerSourceSecond: (second.fallback as Json).answerSource,
    aiEmptyAfterFirst: (first.configAfter as Json | null)?.aiEmpty ?? {},
    aiEmptyAfterSecond: (second.configAfter as Json | null)?.aiEmpty ?? {},
  };
}

// ─── Report ─────────────────────────────────────────────────────────────────
const cell = (v: unknown): string => (v === null || v === undefined || v === "" ? "-" : String(v).replace(/\|/g, "/").replace(/\n/g, " "));

function reportFor(name: string, rec: Json): string {
  const facts = rec.facts as Json;
  const out: string[] = [`## ${name}`, ""];
  out.push(`- URL: ${cell(facts.hostPath)}  | sizes: text ${facts.textLength}, deepText ${facts.deepTextLength}, flightsText ${facts.flightsTextLength}, apiJson ${facts.apiJsonLength} | bookmarklet version: ${cell(facts.bookmarkletVersion)}`);
  for (const label of ["pass1", "pass2"] as const) {
    const p = rec[label] as PassResult;
    out.push("", `### ${name} - ${label === "pass1" ? "first import" : "second import (same capture)"}`, "");
    if (!p.ok) {
      out.push(p.aiUnavailableBlocked ? `BLOCKED: AI unavailable (no key) and this supplier has no stored spec, so spec generation threw: ${cell(p.error)} (${p.wallMs} ms)` : `FAILED: ${cell(p.error)} (${p.wallMs} ms)`);
      continue;
    }
    const ai = p.ai as Json;
    const fb = p.fallback as Json;
    out.push(`- Supplier: ${p.supplierKey} (${p.supplierName}); created=${p.created}; spec ${p.specGenerated ? "GENERATED" : p.specRestored ? "restored from archive" : "existed"}; specNeedsReview=${p.specNeedsReview}`);
    if (p.generatedSpec) {
      const g = p.generatedSpec as Json;
      out.push(`- Generated spec: ${g.fieldRules} field rules, packageType=${cell(g.packageType)}, wait kept=${g.waitKept}`);
    }
    out.push(`- Message: ${p.message}`);
    out.push(`- aiFilled: ${(p.aiFilled as string[]).join(", ") || "(none)"}`);
    out.push(`- AI: ${ai.keyPresent ? "key present" : "AI unavailable (no key)"}; usage calls ${ai.usageCalls} ${JSON.stringify(ai.byFeature)}; tokens prompt ${ai.promptTokens} / completion ${ai.completionTokens} / total ${ai.totalTokens}; attempts ${JSON.stringify(ai.attempts)}; wall ${p.wallMs} ms`);
    out.push(`- Fallback planned: ${(fb.plans as Json[]).map((pl) => `[${pl.packageType}] ${(pl.fields as string[]).join(", ") || "(no fields)"}${pl.itinerary ? " + itinerary" : ""}${(pl.shadow as string[]).length ? ` (shadow: ${(pl.shadow as string[]).join(", ")})` : ""}`).join(" ; ") || "(fallback not reached)"}`);
    out.push(`- Slice lengths sent: ${(fb.sliceLengths as Json[]).map((s) => `${s.content} (+itinerary window ${s.itineraryWindow})`).join(" ; ") || "(no slice built)"}`);
    out.push(`- Fallback answer source (cache hit = replayed, nothing spent): ${(fb.answerSource as string[]).map((st) => (st === "cached" ? "cache=hit" : st === "answered" ? "cache=miss (model asked)" : st)).join(" ; ") || "(model not called)"}`);
    out.push(`- Model answered: ${(fb.modelAnsweredFields as string[][]).map((a) => a.join(", ") || "(nothing)").join(" ; ") || "(model not called)"}`);
    out.push(`- Verified: ${(fb.verifiedFields as Json[]).map((v) => Object.entries(v).map(([k, x]) => `${k}=${cell(x)}`).join(", ") || "(none)").join(" ; ") || "(none)"}`);
    out.push(`- Rejected: ${(fb.rejected as { field: string; reason: string }[][]).map((v) => v.map((x) => `${x.field}:${x.reason}`).join(", ") || "(none)").join(" ; ") || "(none)"}`);
    const v = p.validation as { level: string; issues: Json[] };
    out.push(`- Validation (${v.level}): ${v.issues.length === 0 ? "no issues" : ""}`);
    for (const i of v.issues) out.push(`  - ${i.code} [${i.level}] ${cell(i.field)}: ${cell(i.message)}`);
    const s = p.summary as Json;
    out.push("", "| Field | Value |", "|---|---|");
    for (const k of ["package_type", ...SUMMARY_KEYS]) out.push(`| ${k} | ${cell(s[k])} |`);
    out.push(`| itinerary days | ${s.itinerary_days} |`, `| images (hotel/room) | ${(s.images as Json).hotel}/${(s.images as Json).room} |`);
    const flights = s.flights as string[];
    out.push(`| flights | ${flights.length === 0 ? "-" : flights.length + " leg(s)"} |`);
    for (const f of flights) out.push(`|  | ${cell(f)} |`);
    const cfg = p.configAfter as Json | null;
    if (cfg) {
      out.push("", `Config after: hasSpec=${cfg.hasSpec}, fieldRules=${cfg.specFieldRules}, specNeedsReview=${cfg.specNeedsReview}, generated in this run=${cfg.specGeneratedInThisRun}, repairCandidates=${JSON.stringify(Object.fromEntries(Object.entries(cfg.repairCandidates as Record<string, unknown[]>).map(([k, a]) => [k, a.length])))}, repairedFields=${JSON.stringify(Object.keys(cfg.repairedFields as Json))}, aiEmpty=${JSON.stringify(cfg.aiEmpty)}`);
    }
    out.push("", "<details><summary>Full quote</summary>", "", "```json", JSON.stringify(p.quote, null, 2), "```", "</details>");
  }
  out.push("", "### Second pass vs first", "", "```json", JSON.stringify(rec.secondPassDiff, null, 2), "```", "");
  return out.join("\n");
}

describe.skipIf(!ENABLED)("live import of real bookmarklet captures", () => {
  const dir = resolve(process.cwd(), process.env.LIVE_IMPORT_DIR ?? "scrape-folder");
  const outDir = join(dir, "_results");
  const sections: string[] = [];
  const touched = new Set<string>();

  beforeAll(() => {
    clearFallbackAnswerCache();
    seedRows();
    installRepository();
    installObservers();
    const log = (...a: unknown[]): void => {
      const line = a.map((x) => (typeof x === "string" ? x : "")).join(" ");
      if (line.startsWith("[scraper]") || line.startsWith("[usage]")) trace.logs.push(line);
    };
    vi.spyOn(console, "log").mockImplementation(log);
    vi.spyOn(console, "error").mockImplementation(log);
    vi.spyOn(console, "warn").mockImplementation(log);
    mkdirSync(outDir, { recursive: true });
  });

  afterAll(() => {
    const finalConfigs = [...touched].map((k) => configSnapshot(k));
    writeFileSync(join(outDir, "final-config.json"), JSON.stringify(finalConfigs, null, 2));
    const head = [
      "# Live import report",
      "",
      `Generated ${new Date().toISOString()}. OpenAI key present: ${Boolean(process.env.OPENAI_API_KEY)}. Seed suppliers: ${supplierScraperSeed.length}.`,
      "",
    ];
    const tail = ["## Final in-memory config of touched suppliers", "", "```json", JSON.stringify(finalConfigs, null, 2), "```", ""];
    writeFileSync(join(outDir, "REPORT.md"), [...head, ...sections, ...tail].join("\n"));
  });

  const files = ENABLED ? readdirSync(dir).filter((f) => /\.txt$/i.test(f)).sort() : [];

  it("found captures to run", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`imports ${file} twice without throwing`, { timeout: 180_000 }, async () => {
      const name = file.replace(/\.txt$/i, "").toLowerCase();
      const capture = JSON.parse(readFileSync(join(dir, file), "utf8")) as Capture;
      const input = toInput(capture);
      const first = await runPass(input);
      const second = await runPass(input);
      for (const p of [first.pass, second.pass]) if (p.ok) touched.add(p.supplierKey as string);
      const rec: Json = { name, facts: captureFacts(capture), pass1: first.pass, pass2: second.pass, secondPassDiff: diffPasses(first.pass, second.pass, first.quote, second.quote) };
      writeFileSync(join(outDir, `${name}.result.json`), JSON.stringify(rec, null, 2));
      sections.push(reportFor(name, rec));
      expect(first.pass.ok || first.pass.aiUnavailableBlocked === true, String(first.pass.error)).toBe(true);
      expect(second.pass.ok || second.pass.aiUnavailableBlocked === true, String(second.pass.error)).toBe(true);
    });
  }
});
