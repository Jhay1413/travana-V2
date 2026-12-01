import { describe, expect, it } from "vitest";
import type { ExtractionSpec, FieldRule } from "./extraction.types";
import { runExtractionSpec, runExtractionSpecDetailed } from "./extraction.interpreter";
import { sanitiseRule, validateForPromotion, type RepairCapture, type SpecRun } from "./ai-repair";
import { fieldRuleSchema } from "./extraction-ai.service";
import { planAiFallback } from "./fallback-plan";
import { specForArchive } from "./repair-candidates";
import { validateQuote } from "./extraction.validate";
import type { ScrapedQuoteJson } from "../../easyjet/easyjet.types";

// A repair may sit BEHIND a hand-picked rule as a backup: the pick is never replaced or edited, and the
// interpreter reads the backup only when the pick resolves empty.

const FILLER = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor.";
const PAGE = ["Welcome to Acme Holidays", "Resort", "Playa Blanca", "Total price", "£2,400.00", FILLER, FILLER].join("\n");
const capture: RepairCapture = { url: "https://www.acme.test/deal/1", title: "Acme deal", text: PAGE };
const ctx = { title: capture.title, text: capture.text, url: capture.url };

const PICK: FieldRule = {
  from: "text",
  group: 1,
  regex: "NOPE (.+)",
  origin: "picked",
  verifiedValue: "Playa Blanca",
  strategy: "label-anchored",
  pickedAt: "2028-01-01T00:00:00.000Z",
};
const BACKUP: FieldRule = { from: "text", group: 1, regex: String.raw`(?:^|\n)\s*Resort\s*\n+\s*([^\n]+)`, origin: "ai-repaired", strategy: "label-anchored" };
const specOf = (resort: FieldRule): ExtractionSpec => ({ version: 1, fields: { resort } });
const resortOf = (spec: ExtractionSpec, text = PAGE) => (runExtractionSpec(spec, { ...ctx, text }, "fixed") as unknown as Record<string, unknown>).resort;

describe("interpreter: backup behind a rule", () => {
  it("uses the backup only when the rule itself resolves empty", () => {
    expect(resortOf(specOf({ ...PICK, backup: BACKUP }))).toBe("Playa Blanca");
    expect(resortOf(specOf(PICK))).not.toBe("Playa Blanca"); // no backup: the pick's own empty result stands
  });

  it("lets the pick win when it matches again", () => {
    const pickMatching: FieldRule = { ...PICK, regex: String.raw`(?:^|\n)\s*Total price\s*\n+\s*(£[^\n]+)` };
    expect(resortOf(specOf({ ...pickMatching, backup: BACKUP }))).toBe("£2,400.00");
  });

  it("reports which fields the backup produced", () => {
    const detailed = runExtractionSpecDetailed(specOf({ ...PICK, backup: BACKUP }), ctx, "fixed");
    expect(detailed.backupFields).toEqual(["resort"]);
    const pickWins = runExtractionSpecDetailed(specOf({ ...PICK, regex: String.raw`Resort\s*\n+\s*([^\n]+)`, backup: BACKUP }), ctx, "fixed");
    expect(pickWins.backupFields).toEqual([]);
  });

  it("ignores a backup's own backup (one level only)", () => {
    const nested: FieldRule = { ...BACKUP, regex: "NOPE2 (.+)", backup: { ...BACKUP } };
    expect(resortOf(specOf({ ...PICK, backup: nested }))).not.toBe("Playa Blanca");
  });

  it("keeps `fallback` meaning: a static default tried after the rule AND its backup are empty", () => {
    const dead: FieldRule = { ...BACKUP, regex: "NOPE3 (.+)" };
    expect(resortOf(specOf({ ...PICK, fallback: "Default Resort", backup: dead }))).toBe("Default Resort");
    // the backup wins over the static default
    expect(resortOf(specOf({ ...PICK, fallback: "Default Resort", backup: BACKUP }))).toBe("Playa Blanca");
    // a rule with a fallback and no backup is unchanged
    expect(resortOf(specOf({ ...PICK, fallback: "Default Resort" }))).toBe("Default Resort");
  });
});

describe("candidates are never nested", () => {
  it("sanitiseRule rejects a candidate that carries a backup", () => {
    expect(sanitiseRule({ from: "text", regex: "(x)", group: 1 })).not.toBeNull();
    expect(sanitiseRule({ from: "text", regex: "(x)", group: 1, backup: { regex: "(y)" } })).toBeNull();
  });

  it("validateForPromotion refuses a stored candidate with a nested backup", () => {
    const verdict = validateForPromotion({
      field: "resort",
      storedRule: { ...BACKUP, backup: { regex: "(y)" } },
      spec: specOf(PICK),
      capture,
      aiValue: "Playa Blanca",
      run: realRun(),
      asBackup: true,
    });
    expect(verdict).toEqual({ ok: false, reason: "rule_invalid" });
  });
});

const realRun = (disturb?: (spec: ExtractionSpec) => Record<string, unknown>, issues: (spec: ExtractionSpec) => SpecRun["issues"] = () => []) =>
  (spec: ExtractionSpec): SpecRun => ({
    quote: { ...(runExtractionSpec(spec, capture, "fixed") as unknown as Record<string, unknown>), ...(disturb?.(spec) ?? {}) },
    issues: issues(spec),
  });
const attach = (over: Partial<Parameters<typeof validateForPromotion>[0]> = {}) =>
  validateForPromotion({ field: "resort", storedRule: BACKUP, spec: specOf(PICK), capture, aiValue: "Playa Blanca", run: realRun(), asBackup: true, ...over });

describe("validateForPromotion as a backup", () => {
  it("accepts a clean backup behind an empty pick, returning the rule to attach", () => {
    const verdict = attach();
    expect(verdict.ok).toBe(true);
    if (verdict.ok) expect(verdict.rule).toMatchObject({ origin: "ai-repaired", strategy: "label-anchored" });
  });

  it("refuses when the field is not a picked rule, or the pick already has a backup", () => {
    expect(attach({ spec: specOf({ ...PICK, origin: "generated" }) })).toEqual({ ok: false, reason: "rule_invalid" });
    expect(attach({ spec: specOf({ ...PICK, backup: BACKUP }) })).toEqual({ ok: false, reason: "backup_exists" });
  });

  it("refuses when the pick is not empty on this capture", () => {
    const matching: FieldRule = { ...PICK, regex: String.raw`Resort\s*\n+\s*([^\n]+)` };
    expect(attach({ spec: specOf(matching) })).toEqual({ ok: false, reason: "pick_not_empty" });
  });

  it("refuses a backup that does not reproduce the verified AI value", () => {
    expect(attach({ aiValue: "Costa Adeje" })).toEqual({ ok: false, reason: "no_confirm" });
  });

  it("refuses a backup that changes ANOTHER field's output", () => {
    const run = realRun((spec) => (spec.fields.resort?.backup ? { hotel_description: "changed" } : {}));
    expect(attach({ run })).toEqual({ ok: false, reason: "other_field_changed" });
  });

  it("refuses a backup that introduces a new validation issue", () => {
    const run = realRun(undefined, (spec) => (spec.fields.resort?.backup ? [{ code: "NEW_PROBLEM", field: "resort" }] : [{ code: "OLD" }]));
    expect(attach({ run })).toEqual({ ok: false, reason: "new_validation_issue" });
  });

  it("runs the FULL spec with the pick intact and the backup attached", () => {
    const seen: ExtractionSpec[] = [];
    const run = (spec: ExtractionSpec): SpecRun => {
      seen.push(spec);
      return realRun()(spec);
    };
    expect(attach({ run }).ok).toBe(true);
    const withBackup = seen.find((s) => s.fields.resort?.backup);
    expect(withBackup?.fields.resort).toEqual({ ...PICK, backup: expect.objectContaining({ origin: "ai-repaired" }) });
  });
});

describe("specForArchive with a backup entry", () => {
  it("takes only the attached repair off the pick and keeps every pick key", () => {
    const spec = specOf({ ...PICK, backup: BACKUP });
    const archived = specForArchive(spec, { resort: { promotedAt: "t", failures: 0, successes: 0, previousRule: null, asBackup: true } });
    expect(archived.fields.resort).toEqual(PICK);
  });
});

describe("spec schema", () => {
  it("keeps a backup through the field-rule schema (one level)", () => {
    const parsed = fieldRuleSchema.parse({ ...PICK, backup: BACKUP });
    expect(parsed.backup).toMatchObject({ regex: BACKUP.regex, origin: "ai-repaired" });
    expect(fieldRuleSchema.parse(PICK).backup).toBeUndefined();
  });
});

describe("planning and validation with a backup", () => {
  const quote = (over: Record<string, unknown> = {}): ScrapedQuoteJson => ({ resort: "Playa Blanca", ...over }) as unknown as ScrapedQuoteJson;
  const spec = (): ExtractionSpec => ({ version: 1, fields: { resort: { ...PICK, backup: BACKUP }, accommodation: { from: "text", regex: "(x)", group: 1 } } });

  it("still warns PICKED_FIELD_MISSED when the backup filled the field, and says so", () => {
    const withBackup = validateQuote(quote(), { url: capture.url, text: PAGE, spec: spec(), backupFields: ["resort"] });
    const issue = withBackup.issues.find((i) => i.code === "PICKED_FIELD_MISSED" && i.field === "resort");
    expect(issue?.level).toBe("warn");
    expect(issue?.message).toMatch(/backup/);
    const plain = validateQuote(quote(), { url: capture.url, text: PAGE, spec: spec() });
    expect(plain.issues.some((i) => i.code === "PICKED_FIELD_MISSED" && i.field === "resort")).toBe(false);
  });

  it("does not plan a field the backup filled, because it has a value", () => {
    const q = quote();
    const validation = validateQuote(q, { url: capture.url, text: PAGE, spec: spec(), backupFields: ["resort"] });
    expect(planAiFallback(q, validation, spec()).fields).not.toContain("resort");
  });

  it("does plan the pick's field when the backup also found nothing", () => {
    const q = quote({ resort: "" });
    const validation = validateQuote(q, { url: capture.url, text: PAGE, spec: spec() });
    expect(planAiFallback(q, validation, spec()).fields).toContain("resort");
  });

  it("allows a backup-filled picked field as a shadow field (probation), never a plain picked one", () => {
    const q = quote();
    const validation = validateQuote(q, { url: capture.url, text: PAGE, spec: spec(), backupFields: ["resort"] });
    expect(planAiFallback(q, validation, spec(), undefined, undefined, ["resort"]).shadow).toEqual(["resort"]);
    const plainPick: ExtractionSpec = { version: 1, fields: { resort: PICK } };
    expect(planAiFallback(q, validation, plainPick, undefined, undefined, ["resort"]).shadow).toBeUndefined();
  });
});
