import { describe, expect, it } from "vitest";
import type { TemplateSettings, WaTemplate } from "@/features/integrations/types";
import {
  approvedTemplates,
  chooseTemplate,
  choiceProblem,
  noteTemplateName,
  savedChoice,
  savedOnOtherNumber,
  setMapping,
  templateKey,
  toTemplateSettings,
} from "./quote-template-choice";

function tpl(over: Partial<WaTemplate>): WaTemplate {
  return {
    id: "t1", channel_id: "c1", name: "quote_ready", language: "en_GB", category: "UTILITY", header_type: null, header_text: null,
    body_text: "Hi {{1}}, your {{2}} quote: {{3}}", footer_text: null, buttons: null, status: "APPROVED", quality_score: null,
    parameter_format: "positional", last_synced_at: null, created_at: "", updated_at: "", ...over,
  };
}
const approved = [tpl({}), tpl({ id: "t2", name: "plain", body_text: "Your quote is ready" })];
const saved: TemplateSettings = {
  templateName: "quote_ready", templateLanguage: "en_GB", channelId: "c1",
  variables: { "1": { source: "client_first_name" }, "2": { source: "custom", text: "holiday" }, "3": { source: "quote_link" } },
};

describe("approvedTemplates", () => {
  it("keeps only approved", () => {
    expect(approvedTemplates([tpl({}), tpl({ id: "x", status: "PENDING" })])).toHaveLength(1);
  });
});

describe("savedChoice", () => {
  it("restores the saved template and mapping", () => {
    const c = savedChoice(saved, approved, "c1");
    expect(c.key).toBe(templateKey(approved[0]));
    expect(c.mappings["2"]).toEqual({ source: "custom", text: "holiday" });
  });
  it("is none on another number, when missing or not approved", () => {
    expect(savedChoice(saved, approved, "c2").key).toBeNull();
    expect(savedChoice(saved, [], "c1").key).toBeNull();
    expect(savedChoice(undefined, approved, "c1").key).toBeNull();
  });
});

describe("chooseTemplate / setMapping / choiceProblem", () => {
  it("defaults the first to the client's name and the last to the quote link", () => {
    const c = chooseTemplate(templateKey(approved[0]), approved, undefined);
    expect(c.mappings["1"].source).toBe("client_first_name");
    expect(c.mappings["3"].source).toBe("quote_link");
    expect(c.mappings["2"].source).toBe("custom");
  });
  it("blocks saving while fixed text is empty", () => {
    const c = chooseTemplate(templateKey(approved[0]), approved, undefined);
    expect(choiceProblem(c)).toMatch(/fixed-text/);
    expect(choiceProblem(setMapping(c, "2", { text: "holiday" }))).toBeNull();
  });
  it("none has no problem", () => {
    expect(choiceProblem(chooseTemplate(null, approved, undefined))).toBeNull();
  });
});

describe("toTemplateSettings", () => {
  it("builds the save body", () => {
    const c = savedChoice(saved, approved, "c1");
    expect(toTemplateSettings(c, approved, "c1")).toEqual(saved);
  });
  it("clears the template for none", () => {
    expect(toTemplateSettings(chooseTemplate(null, approved, saved), approved, "c1")).toEqual({
      templateName: null, templateLanguage: null, channelId: "c1", variables: {},
    });
  });
});

describe("helpers", () => {
  it("detects a template saved on another number", () => {
    expect(savedOnOtherNumber(saved, "c2")).toBe(true);
    expect(savedOnOtherNumber(saved, "c1")).toBe(false);
  });
  it("names the template for the note", () => {
    expect(noteTemplateName(saved, null)).toBe("quote_ready");
    expect(noteTemplateName(undefined, "from_settings")).toBe("from_settings");
    expect(noteTemplateName(undefined, null)).toBeNull();
  });
});
