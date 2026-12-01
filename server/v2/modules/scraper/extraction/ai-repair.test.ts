import { describe, expect, it } from "vitest";
import { deriveRepairCandidate, eligibleRepairFields, matchCandidate, synthesisePick, type RepairCapture } from "./ai-repair";
import type { ExtractionSpec, FieldRule } from "./extraction.types";

const FILLER = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor.";
const text = (lines: string[]): string => lines.join("\n");

const PAGE = text([
  "Welcome to Acme Holidays",
  "Your holiday",
  "Total price",
  "£1,299.00",
  "Board basis",
  "Half Board",
  "Resort",
  "Playa Blanca",
  "Departing",
  "12 May 2028",
  FILLER,
  FILLER,
]);
const capture = (over: Partial<RepairCapture> = {}): RepairCapture => ({
  url: "https://www.acme.test/deal/1?x=1",
  title: "Acme deal",
  text: PAGE,
  ...over,
});

describe("synthesisePick", () => {
  it("builds the pick shape deriveSpecFromPicks expects", () => {
    const pick = synthesisePick("board_basis", "Half Board", PAGE);
    expect(pick).toMatchObject({
      field: "board_basis",
      value: "Half Board",
      tag: "",
      ancestorTags: [],
      siblingIndex: -1,
      occurrenceCount: 1,
      occurrenceIndex: 0,
    });
    expect(PAGE.slice(pick!.textIndex, pick!.textIndex + 10)).toBe("Half Board");
    expect(pick!.linesBefore.at(-1)).toBe("Board basis");
    expect(pick!.linesAfter[0]).toBe("Resort");
  });

  it("matches evidence whitespace- and case-insensitively", () => {
    expect(synthesisePick("resort", "playa   blanca", PAGE)?.value).toBe("Playa Blanca");
  });

  it("picks the whole line for a label + amount printed on ONE line, and the bare token otherwise", () => {
    // Changed from the bare token: the inline-label strategy needs the whole "Total price £..." line as the value.
    expect(synthesisePick("sales_price", "Total price £1,299.00", text(["Total price £1,299.00", FILLER]))?.value).toBe("Total price £1,299.00");
    expect(synthesisePick("sales_price", "£1,299.00", text(["Total price", "£1,299.00", FILLER]))?.value).toBe("£1,299.00");
    expect(synthesisePick("sales_price", "Total price £1,299.00", text(["Total price", "£1,299.00", FILLER]))?.value).toBe("£1,299.00"); // spans two lines
  });

  // The live TUI holiday page (shape only, no real data): the total sits on one labelled line below a bare per-person line.
  const TUI_LIKE = text(["Edit Search", "New W Hotel", "", "IN TIRANA, ALBANIA", "", "£575.80pp", "Total Price £1151.60", "Continue", "Incl. mandatory fees & taxes", FILLER, FILLER]);
  it("derives a lexicon-only total-price rule for a labelled one-line total (the TUI shape that recorded no candidate)", () => {
    const c = deriveRepairCandidate({ field: "sales_price", evidence: "Total Price £1151.60", aiValue: 1151.6, capture: capture({ text: TUI_LIKE }) });
    expect(c?.strategy).toBe("inline-label");
    const json = JSON.stringify(c);
    expect(json).not.toContain("1151");
    expect(json).not.toContain("TIRANA");
    expect(json).toContain("Total");
  });
  it("still derives nothing for a bare per-person amount whose only neighbours are page content or a total label", () => {
    expect(deriveRepairCandidate({ field: "price_per_person", evidence: "£575.80pp", aiValue: 575.8, capture: capture({ text: TUI_LIKE }) })).toBeNull();
  });

  it("rejects evidence that is absent", () => {
    expect(synthesisePick("resort", "Nowhere", PAGE)).toBeNull();
  });

  it("rejects evidence that does not lie entirely within the first 40,000 chars", () => {
    expect(synthesisePick("resort", "Playa Blanca", `${"x".repeat(39_995)}\nPlaya Blanca`)).toBeNull();
    expect(synthesisePick("resort", "Playa Blanca", `${"y".repeat(39_995)} Playa Blanca`)).toBeNull();
    expect(synthesisePick("resort", "Playa Blanca", `${"x".repeat(39_000)}\nPlaya Blanca`)).not.toBeNull();
  });
});

describe("deriveRepairCandidate", () => {
  it("derives a durable resort rule with origin re-stamped and no page value", () => {
    const c = deriveRepairCandidate({ field: "resort", evidence: "Playa Blanca", aiValue: "Playa Blanca", capture: capture() });
    expect(c).not.toBeNull();
    expect(c!.rule.origin).toBe("ai-repaired");
    expect(c!.rule).not.toHaveProperty("verifiedValue");
    expect(c!.rule).not.toHaveProperty("pickedAt");
    expect(["label-anchored", "inline-label", "label-after", "heading-position", "title-prefix", "title-segment", "url-param"]).toContain(c!.strategy);
    const json = JSON.stringify(c);
    expect(json).not.toContain("Playa Blanca");
    expect(json).not.toContain("acme.test");
    expect(json).toContain("Resort"); // the label is fine
  });

  it("derives a total-labelled price rule that carries no amount", () => {
    const c = deriveRepairCandidate({ field: "sales_price", evidence: "Total price £1,299.00", aiValue: 1299, capture: capture() });
    expect(c).not.toBeNull();
    const json = JSON.stringify(c);
    expect(json).not.toContain("1,299");
    expect(json).not.toContain("1299");
  });

  it("refuses a price rule anchored on an arbitrary neighbouring line", () => {
    const page = text(["Hotel Riu", "Your holiday", "Great offer today", "£1,299.00", "Board basis", "Half Board", FILLER, FILLER]);
    expect(deriveRepairCandidate({ field: "sales_price", evidence: "£1,299.00", aiValue: 1299, capture: capture({ text: page }) })).toBeNull();
  });

  it("refuses a per-person price anchored on a total label", () => {
    expect(deriveRepairCandidate({ field: "price_per_person", evidence: "£1,299.00", aiValue: 1299, capture: capture() })).toBeNull();
  });

  it("returns null for fields outside the fallback scope", () => {
    expect(deriveRepairCandidate({ field: "itinerary", evidence: "Half Board", aiValue: "Half Board", capture: capture() })).toBeNull();
    expect(deriveRepairCandidate({ field: "flights", evidence: "Half Board", aiValue: "Half Board", capture: capture() })).toBeNull();
  });

  it("returns null when the evidence is past the interpreter window", () => {
    const page = `Board basis\n${"z".repeat(40_100)}\nBoard basis\nHalf Board`;
    expect(deriveRepairCandidate({ field: "board_basis", evidence: "Half Board", aiValue: "Half Board", capture: capture({ text: page }) })).toBeNull();
  });

  it("rejects a rule whose regex would embed a long number from the page", () => {
    const page = text(["Ref 20281234", "Playa Blanca", FILLER, FILLER, FILLER]);
    expect(deriveRepairCandidate({ field: "resort", evidence: "Playa Blanca", aiValue: "Playa Blanca", capture: capture({ text: page }) })).toBeNull();
  });
});

describe("matchCandidate", () => {
  it("confirms a rule that reproduces the AI value, and misses one that does not", () => {
    const rule: FieldRule = { from: "text", regex: "Resort\\s*\\n\\s*([^\\n]+)", group: 1 };
    expect(matchCandidate(rule, "resort", capture(), "Playa Blanca")).toBe("confirm");
    expect(matchCandidate(rule, "resort", capture(), "Costa Adeje")).toBe("miss");
    expect(matchCandidate({ from: "text", regex: "Nothing here ([a-z]+)", group: 1 }, "resort", capture(), "Playa Blanca")).toBe("miss");
  });

  it("normalises names case- and whitespace-insensitively", () => {
    const rule: FieldRule = { from: "text", regex: "Resort\\s*\\n\\s*([^\\n]+)", group: 1 };
    expect(matchCandidate(rule, "resort", capture(), "  playa   BLANCA ")).toBe("confirm");
  });

  it("compares numbers numerically", () => {
    const rule: FieldRule = { from: "text", regex: "Total price\\s*\\n\\s*£([\\d,.]+)", group: 1, transform: "number" };
    expect(matchCandidate(rule, "sales_price", capture(), 1299)).toBe("confirm");
    expect(matchCandidate(rule, "sales_price", capture(), "1299.00")).toBe("confirm");
    expect(matchCandidate(rule, "sales_price", capture(), 1300)).toBe("miss");
  });

  it("compares dates as ISO", () => {
    const rule: FieldRule = { from: "text", regex: "Departing\\s*\\n\\s*([^\\n]+)", group: 1, transform: "date" };
    expect(matchCandidate(rule, "travel_date", capture(), "2028-05-12")).toBe("confirm");
    expect(matchCandidate(rule, "travel_date", capture(), "2028-05-13")).toBe("miss");
  });

  it("is inconclusive when the interpreter yields the value with no rule at all", () => {
    // no_of_nights falls back to the URL, so the AI value is reproduced without any rule.
    const cap = capture({ url: "https://www.acme.test/deal?nights=7" });
    const rule: FieldRule = { from: "text", regex: "Stay ([0-9]+)", group: 1, transform: "number" };
    expect(matchCandidate(rule, "no_of_nights", cap, 7)).toBe("inconclusive");
  });

  it("never confirms an invalid stored regex and never throws", () => {
    expect(matchCandidate({ from: "text", regex: "([", group: 1 }, "resort", capture(), "Playa Blanca")).not.toBe("confirm");
  });
});

describe("eligibleRepairFields", () => {
  const spec = (fields: ExtractionSpec["fields"]): ExtractionSpec => ({ version: 1, fields });
  it("keeps planned, AI-filled scalar fields only", () => {
    expect(eligibleRepairFields(["resort", "itinerary", "cruise_date", "country"], ["resort", "itinerary", "cruise_date"], spec({}))).toEqual(["resort"]);
  });
  it("offers an EMPTY (planned) picked field so a repair may sit behind it as a backup, but never one that already has a backup", () => {
    const s = spec({
      resort: { from: "text", regex: "(x)", origin: "picked" },
      country: { from: "text", regex: "(x)", origin: "ai-repaired" },
      destination: { from: "text", regex: "(x)", origin: "picked", backup: { from: "text", regex: "(y)", origin: "ai-repaired" } },
    });
    expect(eligibleRepairFields(["resort", "country", "destination"], ["resort", "country", "destination"], s)).toEqual(["resort", "country"]);
  });
  it("never offers a picked field the AI was not asked about (a non-empty pick is not planned)", () => {
    const s = spec({ resort: { from: "text", regex: "(x)", origin: "picked" } });
    expect(eligibleRepairFields(["resort"], [], s)).toEqual([]);
  });
});

// ─── Allow-list: no page content (names, refs, hotels, airports) in a stored rule ─────────
import { REPAIR_CONNECTORS, REPAIR_LEXICON, REPAIR_URL_PARAMS, UNTERMINATED_CLASS_TOKEN, lexiconOk, literalTokens, sanitiseRule } from "./ai-repair";

describe("deriveRepairCandidate allow-list", () => {
  const pageOf = (...lines: string[]): string => text([...lines, FILLER, FILLER, FILLER]);
  const derive = (field: string, evidence: string, aiValue: string | number, ...lines: string[]) =>
    deriveRepairCandidate({ field, evidence, aiValue, capture: capture({ text: pageOf(...lines) }) });

  it.each([
    ["travel_date", "12 May 2027", "2027-05-12", ["Lead passenger Mrs Jane Doe", "12 May 2027"]],
    ["accommodation", "Hotel Sol Playa", "Hotel Sol Playa", ["Booking for Jane Doe", "Hotel Sol Playa"]],
    ["room_type", "Double Room", "Double Room", ["Booking ref QX-AB", "Double Room"]],
    ["room_type", "Double Room", "Double Room", ["Hotel Sol Playa room", "Double Room"]],
    ["resort", "Playa Blanca", "Playa Blanca", ["Sol Playa resort", "Playa Blanca"]],
    ["travel_date", "12 May 2027", "2027-05-12", ["Departing Manchester", "12 May 2027"]],
    ["room_type", "Double Room", "Double Room", ["Costa del Sol rooms", "Double Room"]],
  ] as const)("stores no candidate for %s anchored on a non-label line (%j)", (field, evidence, value, lines) => {
    expect(derive(field, evidence, value, ...lines)).toBeNull();
  });

  it.each([
    ["travel_date", "12 May 2027", "2027-05-12", ["Departure date", "12 May 2027"]],
    ["no_of_nights", "7 nights", 7, ["Duration", "7 nights"]],
    ["room_type", "Double Room", "Double Room", ["Room type", "Double Room"]],
    ["sales_price", "£2,400", 2400, ["Total price", "£2,400"]],
  ] as const)("still stores a candidate for %s with a real label (%j)", (field, evidence, value, lines) => {
    const c = derive(field, evidence, value, ...lines);
    expect(c).not.toBeNull();
    expect(c!.rule.origin).toBe("ai-repaired");
  });

  it("cannot record board_basis while the interpreter already infers it from the page text", () => {
    // Not provable: the baseline (a never-matching rule) already yields the AI value.
    expect(derive("board_basis", "Half Board", "Half Board", "Board basis", "Half Board")).toBeNull();
  });

  it("only ever stores literal tokens from the field lexicon or the connectors (property)", () => {
    const labels: Record<string, string[]> = {
      travel_date: ["Departure date", "Departing", "Travel date", "Check in", "Sailing date"],
      accommodation: ["Hotel", "Accommodation", "Property", "Hotel name"],
      room_type: ["Room type", "Your room", "Rooms"],
      resort: ["Resort", "Destination", "Location"],
      sales_price: ["Total price", "Grand total", "Total holiday price"],
    };
    const value: Record<string, [string, string | number]> = {
      travel_date: ["12 May 2027", "2027-05-12"],
      accommodation: ["Hotel Sol Playa", "Hotel Sol Playa"],
      room_type: ["Double Room", "Double Room"],
      resort: ["Playa Blanca", "Playa Blanca"],
      sales_price: ["£2,400", 2400],
    };
    let checked = 0;
    for (const [field, list] of Object.entries(labels)) {
      for (const label of list) {
        const [ev, ai] = value[field];
        const c = derive(field, ev, ai, label, ev);
        if (!c) continue;
        checked++;
        const allowed = new Set([...REPAIR_LEXICON[field], ...REPAIR_CONNECTORS, ...(REPAIR_URL_PARAMS[field] ?? [])]);
        for (const token of literalTokens(c.rule)) expect(allowed.has(token), `${field}: ${token}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("rejects fields that have no lexicon", () => {
    expect(derive("travel_date", "12 May 2027", "2027-05-12", "Departure date", "12 May 2027")).not.toBeNull();
    expect(REPAIR_LEXICON.itinerary).toBeUndefined();
  });
});

describe("bracketed page text and rule hygiene", () => {
  const pageOf = (...lines: string[]): string => text([...lines, FILLER, FILLER, FILLER]);
  const derive = (field: string, evidence: string, aiValue: string, ...lines: string[]) =>
    deriveRepairCandidate({ field, evidence, aiValue, capture: capture({ text: pageOf(...lines) }) });

  it("stores no candidate when the anchor line carries bracketed page text", () => {
    expect(derive("resort", "Torremolinos", "Torremolinos", "Resort [Mrs Jane Doe]", "Torremolinos")).toBeNull();
    expect(derive("resort", "Torremolinos", "Torremolinos", "Resort [Ref QX-AB] area", "Torremolinos")).toBeNull();
    expect(derive("room_type", "Double Room", "Double Room", "Room [Jane] type", "Double Room")).toBeNull();
  });

  it("reads an escaped bracket as literal text, so its words are tokens", () => {
    const tokens = literalTokens({ from: "text", regex: String.raw`Resort \[Mrs Jane Doe\] area ([^\n]+)` });
    expect(tokens).toEqual(expect.arrayContaining(["resort", "mrs", "jane", "doe", "area"]));
  });

  it("treats real character classes as syntax with no tokens", () => {
    expect(literalTokens({ from: "text", regex: String.raw`Total ([^\n]+) [£$€]\d` })).toEqual(["total"]);
  });

  it("never throws on nested or unterminated brackets; unterminated is rejected", () => {
    expect(() => literalTokens({ from: "text", regex: "Resort [[a-z]]" })).not.toThrow();
    expect(() => literalTokens({ from: "text", regex: "Resort [abc" })).not.toThrow();
    expect(literalTokens({ from: "text", regex: "Resort [abc" })).toContain(UNTERMINATED_CLASS_TOKEN);
    expect(lexiconOk("resort", { from: "text", regex: "Resort [abc" })).toBe(false);
    expect(lexiconOk("resort", { from: "text", regex: String.raw`Resort\s*\n+([^\n]+)` })).toBe(true);
  });

  it("rejects a rule with an extra key or a wrongly typed value", () => {
    const base = { from: "text" as const, regex: "Resort ([^\\n]+)", group: 1 };
    expect(sanitiseRule({ ...base, origin: "picked", verifiedValue: "x", strategy: "s", pickedAt: "t" })).toEqual(base);
    expect(sanitiseRule({ ...base, map: { a: "b" } })).toBeNull();
    expect(sanitiseRule({ ...base, fallback: "Jane" })).toBeNull();
    expect(sanitiseRule({ ...base, jsonPath: "a.b" })).toBeNull();
    expect(sanitiseRule({ ...base, group: "1" as unknown as number })).toBeNull();
    expect(sanitiseRule({ ...base, regex: 5 as unknown as string })).toBeNull();
  });
});

describe("literalTokens", () => {
  it("ignores regex syntax and the generator's promo boilerplate but keeps words and digits", () => {
    const rule = {
      from: "text" as const,
      regex: String.raw`(?:^|\n)\s*Departure date\s*\n+\s*(?:(?:was|save|saving|rrp|from|now|previously|discount)\b[^\n]*\n+\s*){0,2}([^\n]+)`,
      group: 1,
    };
    expect(literalTokens(rule)).toEqual(["departure", "date"]);
    expect(literalTokens({ from: "text", regex: String.raw`Ref QX12 ([^\n]+)` })).toEqual(["ref", "qx12"]);
  });
});
