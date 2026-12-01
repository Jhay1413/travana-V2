import { describe, expect, it } from "vitest";
import type { ExtractionSpec, FieldRule, RepairCandidate, RepairedField } from "./extraction.types";
import { runExtractionSpec } from "./extraction.interpreter";
import { validateForPromotion, valuesAgree, type RepairCapture, type SpecRun } from "./ai-repair";
import {
  activeRejections,
  applyRepairedOutcome,
  MAX_ROLLBACKS_PER_RULE,
  rollbackLimited,
  specForArchive,
  classifyProbationField,
  classifyRepairedField,
  decideRollback,
  graduate,
  missesBlockPromotion,
  newCandidate,
  noteShadowRun,
  normaliseRepaired,
  probationUnproven,
  promoteThresholdsForTest,
  promotionBlock,
  PROBATION_MAX_SHADOW_RUNS,
  PROBATION_MIN_AGREEMENTS,
  PROMOTE_MIN_AGENCIES,
  REJECTION_EXPIRY_DAYS,
  PROMOTE_MIN_CONFIRMATIONS,
  PROMOTE_MIN_PAGES,
  recordConfirmation,
  ROLLBACK_AFTER_FAILURES,
  shouldRollBack,
} from "./repair-candidates";

const candidate = (over: Partial<RepairCandidate> = {}): RepairCandidate => ({
  rule: { from: "text", regex: "A ([a-z]+)", group: 1, origin: "ai-repaired" },
  strategy: "label-anchored",
  confirmations: PROMOTE_MIN_CONFIRMATIONS,
  misses: 0,
  captureKeys: Array.from({ length: PROMOTE_MIN_PAGES }, (_, i) => `c${i}`),
  orgKeys: Array.from({ length: PROMOTE_MIN_AGENCIES }, (_, i) => `o${i}`),
  firstSeenAt: "t",
  lastSeenAt: "t",
  ...over,
});
const ok = { plannedThisImport: true, aiValueKept: true, liveRule: undefined as FieldRule | undefined, rejected: false };

describe("promotionBlock", () => {
  it("allows a candidate exactly at every threshold", () => {
    expect(promotionBlock(candidate(), ok)).toBeNull();
  });

  it("blocks one confirmation short, one page short and one agency short (when the minimum is above 1)", () => {
    expect(promotionBlock(candidate({ confirmations: PROMOTE_MIN_CONFIRMATIONS - 1 }), ok)).toBe("few_confirmations");
    expect(promotionBlock(candidate({ captureKeys: Array.from({ length: PROMOTE_MIN_PAGES - 1 }, (_, i) => `c${i}`) }), ok)).toBe("few_pages");
    if (PROMOTE_MIN_AGENCIES > 1) {
      expect(promotionBlock(candidate({ orgKeys: Array.from({ length: PROMOTE_MIN_AGENCIES - 1 }, (_, i) => `o${i}`) }), ok)).toBe("few_agencies");
    }
  });

  it("honours injected thresholds, so the agency minimum is a one-line change", () => {
    const single = candidate({ orgKeys: ["o0"] });
    expect(promotionBlock(single, ok, { minConfirmations: 3, minPages: 2, minAgencies: 1 })).toBeNull();
    expect(promotionBlock(single, ok, { minConfirmations: 3, minPages: 2, minAgencies: 2 })).toBe("few_agencies");
    expect(promotionBlock(candidate({ captureKeys: ["c0", "c0"] }), ok, { minConfirmations: 3, minPages: 2, minAgencies: 1 })).toBe("few_pages"); // duplicates are one page
  });

  it("blocks misses that match the confirmations, a picked live rule, a rejected hash, an unplanned field and a missing AI value", () => {
    expect(promotionBlock(candidate({ confirmations: 5, misses: 5 }), ok)).toBe("has_misses");
    // A picked rule is never replaced: a repair may only be attached behind it, and not when it already has a backup.
    expect(promotionBlock(candidate(), { ...ok, liveRule: { from: "text", regex: "(x)", origin: "picked" } })).toBeNull();
    expect(promotionBlock(candidate(), { ...ok, liveRule: { from: "text", regex: "(x)", origin: "picked", backup: { regex: "(y)", origin: "ai-repaired" } } })).toBe("live_rule_picked");
    expect(promotionBlock(candidate(), { ...ok, liveRule: { from: "text", regex: "(x)", origin: "generated" } })).toBeNull();
    expect(promotionBlock(candidate(), { ...ok, rejected: true })).toBe("previously_rejected");
    expect(promotionBlock(candidate(), { ...ok, plannedThisImport: false })).toBe("not_planned");
    expect(promotionBlock(candidate(), { ...ok, aiValueKept: false })).toBe("no_verified_value");
  });

  it("tolerates a stray miss on a well-confirmed candidate (missesBlockPromotion edges)", () => {
    expect(missesBlockPromotion({ confirmations: 3, misses: 0 })).toBe(false);
    expect(missesBlockPromotion({ confirmations: 3, misses: 1 })).toBe(false);
    expect(missesBlockPromotion({ confirmations: 3, misses: 2 })).toBe(false);
    expect(missesBlockPromotion({ confirmations: 3, misses: 3 })).toBe(true); // misses >= confirmations
    expect(missesBlockPromotion({ confirmations: 2, misses: 1 })).toBe(false);
    expect(missesBlockPromotion({ confirmations: 2, misses: 2 })).toBe(true);
    expect(missesBlockPromotion({ confirmations: 4, misses: 3 })).toBe(false); // thick candidates tolerate more
    expect(missesBlockPromotion({ confirmations: 1, misses: 1 })).toBe(true);
    expect(promotionBlock(candidate({ misses: 1 }), ok)).toBeNull();
  });

  it("never reaches the pages minimum by re-importing the same canonical page (single agency)", () => {
    let c = newCandidate({ from: "text", regex: "A ([a-z]+)" }, "label-anchored", { captureKey: "page1", orgKey: "org1" }, "t");
    for (let i = 0; i < 10; i++) c = recordConfirmation(c, { captureKey: "page1", orgKey: "org1" }, "t");
    expect(c.captureKeys).toEqual(["page1"]);
    expect(promotionBlock(c, ok, { minConfirmations: 1, minPages: 2, minAgencies: 1 })).toBe("few_pages");
    c = recordConfirmation(c, { captureKey: "page2", orgKey: "org1" }, "t");
    expect(promotionBlock(c, ok, { minConfirmations: 2, minPages: 2, minAgencies: 1 })).toBeNull();
  });

  it("exposes the tunables", () => {
    expect(promoteThresholdsForTest()).toEqual({ minConfirmations: PROMOTE_MIN_CONFIRMATIONS, minPages: PROMOTE_MIN_PAGES, minAgencies: PROMOTE_MIN_AGENCIES });
  });
});

describe("monitoring counters", () => {
  const entry = (over: Partial<RepairedField> = {}): RepairedField => ({ promotedAt: "t", failures: 0, successes: 0, previousRule: null, ...over });

  it("classifies planned as failure, a clean value as success, and the rest as neutral", () => {
    expect(classifyRepairedField({ planned: true, value: "x", errorOnField: false })).toBe("failure");
    expect(classifyRepairedField({ planned: false, value: "x", errorOnField: false })).toBe("success");
    expect(classifyRepairedField({ planned: false, value: "x", errorOnField: true })).toBe("neutral");
    expect(classifyRepairedField({ planned: false, value: "", errorOnField: false })).toBe("neutral");
    expect(classifyRepairedField({ planned: false, value: 0, errorOnField: false })).toBe("neutral");
  });

  const k = (n: number, o = 1) => ({ captureKey: "page" + n, orgKey: "org" + o });

  it("counts consecutive failures from DISTINCT pages only, resets them on success, and rolls back at the limit", () => {
    let e: RepairedField = entry();
    for (let i = 0; i < ROLLBACK_AFTER_FAILURES - 1; i++) e = applyRepairedOutcome(e, "failure", k(i));
    expect(shouldRollBack(e)).toBe(false);
    e = applyRepairedOutcome(e, "success", k(50));
    expect(e).toMatchObject({ failures: 0, successes: 1 });
    for (let i = 0; i < ROLLBACK_AFTER_FAILURES; i++) e = applyRepairedOutcome(e, "failure", k(100 + i));
    expect(shouldRollBack(e)).toBe(true);
    expect(applyRepairedOutcome(e, "neutral", k(1))).toEqual(e);
  });

  it("does not count the same page failing again, so one page can never trigger a rollback", () => {
    let e: RepairedField = entry();
    for (let i = 0; i < 10; i++) e = applyRepairedOutcome(e, "failure", k(1));
    expect(e.failures).toBe(1);
    expect(shouldRollBack(e)).toBe(false);
    expect(shouldRollBack({ ...e, failures: 5, failurePages: ["page1"] })).toBe(false); // hand-edited count, one page
  });

  it("classifies probation outcomes by the AI's verified opinion only", () => {
    expect(classifyProbationField({ planned: false, shadowEvidence: "agree" })).toBe("agreement");
    expect(classifyProbationField({ planned: false, shadowEvidence: "disagree" })).toBe("failure");
    expect(classifyProbationField({ planned: false, shadowEvidence: "none" })).toBe("neutral");
    expect(classifyProbationField({ planned: true, shadowEvidence: "none" })).toBe("failure");
  });

  it("graduates only with enough agreements on enough distinct pages", () => {
    let e = normaliseRepaired({ ...entry(), probation: true });
    for (let i = 0; i < PROBATION_MIN_AGREEMENTS; i++) e = graduate(applyRepairedOutcome(e, "agreement", k(1)));
    expect(e.probation).toBe(true); // one page, however often
    expect(e.agreements).toBe(1);
    for (let i = 2; i <= PROBATION_MIN_AGREEMENTS; i++) e = graduate(applyRepairedOutcome(e, "agreement", k(i)));
    expect(e).toMatchObject({ probation: false, agreements: PROBATION_MIN_AGREEMENTS });
  });

  it("flags probation as unproven after the maximum shadow runs", () => {
    let e = normaliseRepaired({ ...entry(), probation: true });
    for (let i = 0; i < PROBATION_MAX_SHADOW_RUNS - 1; i++) e = noteShadowRun(e);
    expect(probationUnproven(e)).toBe(false);
    expect(probationUnproven(noteShadowRun(e))).toBe(true);
    expect(probationUnproven({ ...noteShadowRun(e), probation: false })).toBe(false);
  });

  it("treats entries written before probation existed as graduated", () => {
    expect(normaliseRepaired(entry()).probation).toBe(false);
  });
});

describe("archive spec and shadow comparison helpers", () => {
  const live = (regex: string): FieldRule => ({ from: "text", regex, group: 1, origin: "ai-repaired" });
  const entry = (previousRule: FieldRule | null): RepairedField => ({ promotedAt: "t", failures: 0, successes: 0, previousRule });
  const spec: ExtractionSpec = {
    version: 1,
    wait: { textMatches: "x" },
    fields: { a: live("A (.+)"), b: live("B (.+)"), c: { from: "text", regex: "C (.+)", origin: "picked" }, d: { from: "text", regex: "D (.+)" } },
  };

  it("puts every auto-repaired field back to its previous rule (or removes it) before archiving", () => {
    const old: FieldRule = { from: "text", regex: "OLD (.+)", group: 1 };
    const out = specForArchive(spec, { a: entry(old), b: entry(null) });
    expect(out.fields.a).toEqual(old);
    expect(out.fields.b).toBeUndefined();
    expect(out.fields.c).toEqual(spec.fields.c);
    expect(out.fields.d).toEqual(spec.fields.d);
    expect(out.wait).toEqual(spec.wait);
    expect(spec.fields.a.origin).toBe("ai-repaired"); // the live spec is not mutated
  });

  it("keeps a rule a human has since changed, and returns the spec untouched when nothing is repaired", () => {
    expect(specForArchive(spec, { c: entry({ from: "text", regex: "NOT USED" }) }).fields.c).toEqual(spec.fields.c);
    expect(specForArchive(spec, undefined)).toBe(spec);
    expect(specForArchive(spec, {})).toBe(spec);
  });

  it("treats board basis spelling variants as one value when comparing shadow reads", () => {
    expect(valuesAgree("board_basis", "Bed & Breakfast", "Bed and Breakfast")).toBe(true);
    expect(valuesAgree("board_basis", "bed and breakfast", "Bed & Breakfast")).toBe(true);
    expect(valuesAgree("board_basis", "Self-Catering", "Self Catering")).toBe(true);
    expect(valuesAgree("board_basis", "Half Board", "Half Board Plus")).toBe(false);
    expect(valuesAgree("board_basis", "", "Half Board")).toBe(false);
  });
});

describe("rollback decisions and rejection expiry", () => {
  const now = "2028-06-01T00:00:00.000Z";
  const day = 24 * 60 * 60 * 1000;
  const failed = (pages: number, orgs: number): RepairedField => ({
    promotedAt: "t",
    failures: pages,
    successes: 0,
    previousRule: null,
    failurePages: Array.from({ length: pages }, (_, i) => "p" + i),
    failureOrgs: Array.from({ length: orgs }, (_, i) => "o" + i),
  });
  const decide = (entry: RepairedField, extra: Partial<Parameters<typeof decideRollback>[0]> = {}) =>
    decideRollback({ reason: "failures", entry, ruleHash: "h1", now, rollbacks: [], rejections: [], ...extra });

  it("rejects only on failures from >= 2 pages AND >= 2 orgs, or on a second rollback", () => {
    expect(decide(failed(2, 2)).reject).toBe(true);
    expect(decide(failed(2, 1)).reject).toBe(false); // one org alone cannot reject
    expect(decide(failed(1, 2)).reject).toBe(false); // one page cannot reject
    const second = decide(failed(2, 1), { rollbacks: [{ ruleHash: "h1", rolledBackAt: now }] });
    expect(second.reject).toBe(true);
    expect(second.rejections.map((r) => r.ruleHash)).toEqual(["h1"]);
    expect(decide(failed(2, 1), { rollbacks: [{ ruleHash: "other", rolledBackAt: now }] }).reject).toBe(false);
  });

  it("records every rollback with its failure orgs (hashes only, max 5); an unproven probation is flagged and never rejects", () => {
    expect(decide(failed(2, 1)).rollbacks).toEqual([{ ruleHash: "h1", rolledBackAt: now, orgKeys: ["o0"] }]);
    const unproven = decide(failed(0, 0), { reason: "probation_unproven" });
    expect(unproven).toMatchObject({ reject: false });
    expect(unproven.rollbacks).toEqual([{ ruleHash: "h1", rolledBackAt: now, orgKeys: [], unproven: true }]);
    const many = Array.from({ length: 5 }, (_, i) => ({ ruleHash: "x" + i, rolledBackAt: now }));
    expect(decide(failed(2, 1), { rollbacks: many }).rollbacks).toHaveLength(5);
  });

  it("one org alone can flap a rule but never reject it; a different org on the second rollback does", () => {
    const earlier = { ruleHash: "h1", rolledBackAt: now, orgKeys: ["o0"] };
    expect(decide(failed(2, 1), { rollbacks: [earlier] }).reject).toBe(false); // same org again
    const otherOrg: RepairedField = { ...failed(2, 1), failureOrgs: ["o9"] };
    expect(decide(otherOrg, { rollbacks: [earlier] }).reject).toBe(true); // an org not behind the earlier rollback
    const mixed: RepairedField = { ...failed(2, 2), failureOrgs: ["o0", "o9"] };
    expect(decide(mixed, { rollbacks: [earlier] }).reject).toBe(true);
  });

  it("an unproven rollback is never the 'earlier' rollback that makes a later one a second", () => {
    const unproven = { ruleHash: "h1", rolledBackAt: now, orgKeys: [], unproven: true };
    expect(decide(failed(2, 1), { rollbacks: [unproven] }).reject).toBe(false);
  });

  it("pauses a rule after MAX_ROLLBACKS_PER_RULE rollbacks in the window (unproven ones count), not before", () => {
    const nowMs = Date.parse(now);
    const rec = (hash: string, unproven = false) => ({ ruleHash: hash, rolledBackAt: now, orgKeys: [], ...(unproven ? { unproven: true } : {}) });
    const some = Array.from({ length: MAX_ROLLBACKS_PER_RULE - 1 }, () => rec("h1"));
    expect(rollbackLimited(some, "h1", nowMs)).toBe(false);
    expect(rollbackLimited([...some, rec("h1", true)], "h1", nowMs)).toBe(true);
    expect(rollbackLimited([...some, rec("other")], "h1", nowMs)).toBe(false); // other rules do not count
    const old = new Date(nowMs - (REJECTION_EXPIRY_DAYS + 1) * day).toISOString();
    expect(rollbackLimited([...some, { ...rec("h1"), rolledBackAt: old }], "h1", nowMs)).toBe(false); // the window passes
    expect(promotionBlock(candidate(), { ...ok, rollbackLimited: true })).toBe("rollback_limit");
    expect(promotionBlock(candidate(), { ...ok, rollbackLimited: false })).toBeNull();
  });

  it("ignores rejections older than the expiry window", () => {
    const nowMs = Date.parse(now);
    const fresh = { ruleHash: "a", rolledBackAt: new Date(nowMs - (REJECTION_EXPIRY_DAYS - 1) * day).toISOString() };
    const stale = { ruleHash: "b", rolledBackAt: new Date(nowMs - (REJECTION_EXPIRY_DAYS + 1) * day).toISOString() };
    const junk = { ruleHash: "c", rolledBackAt: "not a date" };
    expect(activeRejections([fresh, stale, junk], nowMs).map((r) => r.ruleHash)).toEqual(["a"]);
    expect(activeRejections(undefined, nowMs)).toEqual([]);
    // an expired rollback record does not make the next rollback a "second" one
    expect(decide(failed(2, 1), { rollbacks: [stale] }).reject).toBe(false);
  });
});

// ─── Fresh system validation ─────────────────────────────────────────────────
const FILLER = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor.";
const PAGE = ["Welcome to Acme Holidays", "Resort", "Playa Blanca", "Price", "£1,299.00", "Total price", "£2,400.00", FILLER, FILLER].join("\n");
const capture: RepairCapture = { url: "https://www.acme.test/deal/1", title: "Acme deal", text: PAGE };
const baseSpec: ExtractionSpec = { version: 1, fields: {} };
const realRun = (extraIssues: (spec: ExtractionSpec) => SpecRun["issues"] = () => []) => (spec: ExtractionSpec): SpecRun => ({
  quote: runExtractionSpec(spec, capture, "fixed") as unknown as Record<string, unknown>,
  issues: extraIssues(spec),
});
const resortRule: FieldRule = { from: "text", group: 1, regex: String.raw`(?:^|\n)\s*Resort\s*\n+\s*([^\n]+)`, origin: "ai-repaired", strategy: "label-anchored" };
const validate = (field: string, storedRule: FieldRule, aiValue: string | number, run = realRun(), spec = baseSpec) =>
  validateForPromotion({ field, storedRule, spec, capture, aiValue, run });

describe("validateForPromotion", () => {
  it("accepts a clean candidate and stamps origin ai-repaired", () => {
    const verdict = validate("resort", resortRule, "Playa Blanca");
    expect(verdict.ok).toBe(true);
    if (verdict.ok) expect(verdict.rule).toMatchObject({ origin: "ai-repaired", strategy: "label-anchored" });
  });

  it("refuses a stored rule tampered to include a non-lexicon word", () => {
    const tampered = { ...resortRule, regex: String.raw`(?:Resort|Jane Doe)\s*\n+\s*([^\n]+)` };
    expect(validate("resort", tampered, "Playa Blanca")).toEqual({ ok: false, reason: "not_lexicon" });
  });

  it("refuses a hand-edited stored rule containing bracketed page text at promotion time too", () => {
    const tampered = { ...resortRule, regex: String.raw`(?:^|\n)\s*Resort \[Mrs Jane Doe\]\s*\n+\s*([^\n]+)` };
    expect(validate("resort", tampered, "Playa Blanca")).toEqual({ ok: false, reason: "not_lexicon" });
    const unterminated = { ...resortRule, regex: "Resort [Mrs Jane" };
    expect(validate("resort", unterminated, "Playa Blanca").ok).toBe(false);
  });

  it("refuses a rule with an extra key or no regex", () => {
    expect(validate("resort", { ...resortRule, map: { a: "b" } }, "Playa Blanca")).toEqual({ ok: false, reason: "rule_invalid" });
    expect(validate("resort", { from: "text" }, "Playa Blanca")).toEqual({ ok: false, reason: "rule_invalid" });
    expect(validate("resort", { ...resortRule, regex: "([" }, "Playa Blanca")).toEqual({ ok: false, reason: "rule_invalid" });
  });

  it("refuses a rule that does not reproduce the AI value on this capture", () => {
    expect(validate("resort", resortRule, "Costa Adeje")).toEqual({ ok: false, reason: "no_confirm" });
  });

  it("refuses a candidate that changes ANOTHER field's output", () => {
    // The fake run lets the swapped spec disturb a different field.
    const run = (spec: ExtractionSpec): SpecRun => {
      const base = realRun()(spec);
      return spec.fields.resort ? { ...base, quote: { ...base.quote, hotel_description: "changed" } } : base;
    };
    expect(validate("resort", resortRule, "Playa Blanca", run)).toEqual({ ok: false, reason: "other_field_changed" });
  });

  it("allows only the fields that legitimately follow (geography chain)", () => {
    const run = (spec: ExtractionSpec): SpecRun => realRun()(spec);
    const countryRule: FieldRule = { ...resortRule, regex: String.raw`(?:^|\n)\s*Resort\s*\n+\s*([^\n]+)` };
    // country swaps also fill destination/resort (carry-down): that is expected, not a disturbance.
    expect(validate("country", countryRule, "Playa Blanca", run).ok).toBe(true);
  });

  it("refuses a candidate that introduces a new validation issue", () => {
    const run = realRun((spec) => (spec.fields.resort ? [{ code: "NEW_PROBLEM", field: "resort" }] : [{ code: "OLD_PROBLEM" }]));
    expect(validate("resort", resortRule, "Playa Blanca", run)).toEqual({ ok: false, reason: "new_validation_issue" });
    // An issue the regex-only result already had is not "new".
    const sameIssue = realRun(() => [{ code: "OLD_PROBLEM" }]);
    expect(validate("resort", resortRule, "Playa Blanca", sameIssue).ok).toBe(true);
  });

  it("refuses a sales_price candidate without an explicit total token, accepts one with it", () => {
    const weak: FieldRule = { from: "text", group: 1, regex: String.raw`(?:^|\n)\s*Price\s*\n+\s*£([\d,.]+)`, transform: "number", origin: "ai-repaired" };
    expect(validate("sales_price", weak, 1299)).toEqual({ ok: false, reason: "money_label_weak" });
    const total: FieldRule = { ...weak, regex: String.raw`(?:^|\n)\s*Total price\s*\n+\s*£([\d,.]+)` };
    expect(validate("sales_price", total, 2400).ok).toBe(true);
  });

  it("refuses a price_per_person candidate without a per-person token", () => {
    const rule: FieldRule = { from: "text", group: 1, regex: String.raw`(?:^|\n)\s*Price\s*\n+\s*£([\d,.]+)`, transform: "number", origin: "ai-repaired" };
    expect(validate("price_per_person", rule, 1299)).toEqual({ ok: false, reason: "money_label_weak" });
  });
});
