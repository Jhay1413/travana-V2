import { describe, it, expect } from "vitest";
import type { MessageDetailKey } from "./message-centre.contract";
import {
  fromDisplay, fromDisplayNumbered, insertDetail, namedDetailsIn, renumber, templateChecks, toDisplay,
  type TemplateCheckInput,
} from "./placeholders";

describe("insertDetail", () => {
  it("inserts at the cursor and moves the cursor after the token", () => {
    const r = insertDetail("Hello , welcome", [], 6, "first_name");
    expect(r.body).toBe("Hello {{1}}, welcome");
    expect(r.details).toEqual(["first_name"]);
    expect(r.cursor).toBe(11);
  });
  it("renumbers when inserted before an existing detail", () => {
    const r = insertDetail("Trip to {{1}}", ["destination"], 0, "first_name");
    expect(r.body).toBe("{{1}}Trip to {{2}}");
    expect(r.details).toEqual(["first_name", "destination"]);
  });
  it("inserts in the middle of several details", () => {
    const r = insertDetail("A {{1}} B {{2}} C", ["first_name", "destination"], 8, "agent_name");
    expect(r.body).toBe("A {{1}} {{2}}B {{3}} C");
    expect(r.details).toEqual(["first_name", "agent_name", "destination"]);
  });
  it("clamps an out-of-range cursor", () => {
    expect(insertDetail("Hi", [], 99, "first_name").body).toBe("Hi{{1}}");
  });
});

describe("renumber", () => {
  it("closes the gap after a middle detail is removed", () => {
    const details: MessageDetailKey[] = ["first_name", "destination", "agent_name"];
    const r = renumber("Hi {{1}}, from {{3}}", details);
    expect(r.body).toBe("Hi {{1}}, from {{2}}");
    expect(r.details).toEqual(["first_name", "agent_name"]);
  });
  it("orders by appearance and reuses the number for a repeated placeholder", () => {
    const r = renumber("{{2}} then {{1}} then {{2}}", ["first_name", "destination"]);
    expect(r.body).toBe("{{1}} then {{2}} then {{1}}");
    expect(r.details).toEqual(["destination", "first_name"]);
  });
  it("leaves placeholders with no detail untouched", () => {
    expect(renumber("Hi {{4}}", ["first_name"]).body).toBe("Hi {{4}}");
  });
});

describe("toDisplay / fromDisplay", () => {
  it("round trips the named form", () => {
    const stored = "Hi {{first_name}}, your quote {{quote_link}} ends {{quote_valid_until}}";
    const shown = toDisplay(stored);
    expect(shown).toBe("Hi {First name}, your quote {Quote link} ends {Quote valid until}");
    expect(fromDisplay(shown)).toBe(stored);
  });
  it("shows numbered placeholders with their detail labels", () => {
    expect(toDisplay("Hi {{1}}, {{2}}", ["first_name", "destination"])).toBe("Hi {First name}, {Destination}");
  });
  it("round trips the numbered form", () => {
    const { body, details } = fromDisplayNumbered("Hi {First name}, {Destination} for {First name}");
    expect(body).toBe("Hi {{1}}, {{2}} for {{1}}");
    expect(toDisplay(body, details)).toBe("Hi {First name}, {Destination} for {First name}");
  });
  it("leaves unknown labels and keys alone", () => {
    expect(fromDisplay("Hi {Nope}")).toBe("Hi {Nope}");
    expect(toDisplay("Hi {{nope}}")).toBe("Hi {{nope}}");
  });
  it("lists named details once in order", () => {
    expect(namedDetailsIn("{{agent_name}} {{first_name}} {{agent_name}}")).toEqual(["agent_name", "first_name"]);
  });
});

describe("templateChecks", () => {
  const ok: TemplateCheckInput = {
    name: "quote_link_v1", category: "UTILITY", header: null, footer: null, buttonText: null,
    body: "Hi {{1}}, your quote is ready.", details: ["first_name"],
  };
  const rules = (c: Partial<TemplateCheckInput>): string[] => templateChecks({ ...ok, ...c }).map((i) => i.rule);

  it("passes a valid template", () => {
    expect(templateChecks(ok)).toEqual([]);
  });
  it("checks the name pattern", () => {
    expect(rules({ name: "Bad Name" })).toContain("name");
    expect(rules({ name: "" })).toContain("name");
  });
  it("checks body length", () => {
    expect(rules({ body: "" })).toContain("body_length");
    expect(rules({ body: "a".repeat(1025), details: [] })).toContain("body_length");
  });
  it("checks header, footer and button limits", () => {
    expect(rules({ header: "h".repeat(61) })).toContain("header_length");
    expect(rules({ footer: "f".repeat(61) })).toContain("footer_length");
    expect(rules({ buttonText: "b".repeat(26) })).toContain("button_length");
  });
  it("requires placeholders in order", () => {
    expect(rules({ body: "Hi {{2}}, ok", details: ["first_name"] })).toContain("placeholder_order");
  });
  it("requires one detail per placeholder", () => {
    expect(rules({ details: [] })).toContain("details_count");
    expect(rules({ details: null })).not.toContain("details_count");
  });
  it("refuses a detail at the start or end", () => {
    expect(rules({ body: "{{1}} is ready", details: ["first_name"] })).toContain("edge_detail");
    expect(rules({ body: "Ready for {{1}}", details: ["first_name"] })).toContain("edge_detail");
  });
  it("refuses touching details", () => {
    expect(rules({ body: "Hi {{1}}{{2}} ok", details: ["first_name", "destination"] })).toContain("touching_details");
    expect(rules({ body: "Hi {{1}} {{2}} ok", details: ["first_name", "destination"] })).not.toContain("touching_details");
  });
  it("needs opt-out wording for marketing only", () => {
    expect(rules({ category: "MARKETING" })).toContain("marketing_opt_out");
    expect(rules({ category: "MARKETING", footer: "Reply STOP to opt out" })).not.toContain("marketing_opt_out");
    expect(rules({ category: "UTILITY" })).not.toContain("marketing_opt_out");
  });
});
