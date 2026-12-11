import { describe, expect, it } from "vitest";
import {
  DAYS_ERROR,
  draftFromSettings,
  draftProblems,
  insertQuoteDetail,
  messageLength,
  messageProblem,
  parseDays,
  previewText,
  testBlockedReason,
  toQuoteInput,
  unsafeCharacters,
  whatsappNote,
} from "./quote-message";
import type { QuoteMessageSettings } from "../types";

const settings: QuoteMessageSettings = {
  body: "Hi {{first_name}}, your quote is ready: {{quote_link}}",
  isDefault: false,
  signOffWithAgentName: true,
  linkDays: 7,
  whatsappTemplate: null,
};

describe("draftFromSettings / toQuoteInput", () => {
  it("shows labels and stores named placeholders again", () => {
    const draft = draftFromSettings(settings);
    expect(draft.text).toBe("Hi {First name}, your quote is ready: {Quote link}");
    expect(toQuoteInput(draft)).toEqual({ body: settings.body, signOffWithAgentName: true, linkDays: 7 });
  });
});

describe("parseDays", () => {
  it("accepts 1 to 90", () => {
    expect(parseDays("1")).toBe(1);
    expect(parseDays(" 90 ")).toBe(90);
  });
  it("refuses everything else", () => {
    for (const v of ["", "0", "91", "1.5", "-3", "abc", "7 days"]) expect(parseDays(v)).toBeNull();
  });
});

describe("messageProblem", () => {
  it("passes a good message", () => {
    expect(messageProblem("Hi {First name}: {Quote link}")).toBeNull();
  });
  it("needs text", () => {
    expect(messageProblem("   ")).toMatch(/Write the message/);
  });
  it("needs the quote link", () => {
    expect(messageProblem("Hi {First name}")).toMatch(/quote link/);
  });
  it("refuses characters a text message cannot carry and names them", () => {
    expect(messageProblem("Hi {Quote link} \u2014 bye")).toContain("\u2014");
    expect(unsafeCharacters("a\u2014b\u2014\u201c")).toEqual(["\u2014", "\u201c"]);
  });
  it("refuses more than 480 characters of stored text", () => {
    expect(messageProblem(`{Quote link}${"a".repeat(480)}`)).toMatch(/480/);
    expect(messageProblem(`{Quote link}${"a".repeat(480 - "{{quote_link}}".length)}`)).toBeNull();
  });
  it("refuses details this message cannot use", () => {
    expect(messageProblem("{Agency name} {Quote link}")).toMatch(/can't be used/);
  });
  it("counts the stored form", () => {
    expect(messageLength("{Quote link}")).toBe("{{quote_link}}".length);
  });
});

describe("draftProblems", () => {
  it("reports days separately", () => {
    const p = draftProblems({ text: "{Quote link}", signOff: false, days: "120" });
    expect(p).toEqual({ message: null, days: DAYS_ERROR });
  });
});

describe("previewText", () => {
  it("fills sample details and ends with the agency name", () => {
    expect(previewText("Hi {First name}: {Quote link}", false)).toBe("Hi Sarah: https://example.com/q/AbC123 - Sunny Travel");
  });
  it("puts the agent before the agency when signing off", () => {
    expect(previewText("{Quote link}", true)).toMatch(/ - James, Sunny Travel$/);
  });
});

describe("insertQuoteDetail", () => {
  it("inserts the label at the cursor and moves the cursor after it", () => {
    expect(insertQuoteDetail("Hi , bye", 3, "first_name")).toEqual({ text: "Hi {First name}, bye", cursor: 15 });
  });
  it("clamps a cursor outside the text", () => {
    expect(insertQuoteDetail("ab", 99, "shop_phone").text).toBe("ab{Shop phone}");
  });
});

describe("testBlockedReason", () => {
  const ok = { message: null, days: null };
  it("allows a test of the saved, valid message", () => {
    expect(testBlockedReason(false, ok)).toBeNull();
  });
  it("blocks while unsaved or invalid", () => {
    expect(testBlockedReason(true, ok)).toMatch(/Save/);
    expect(testBlockedReason(false, { message: "x", days: null })).toMatch(/Fix/);
  });
});

describe("whatsappNote", () => {
  it("names the template when one is chosen", () => {
    const n = whatsappNote("quote_ready");
    expect(n.templateName).toBe("quote_ready");
    expect(n.text).toContain("last 24 hours");
    expect(n.text).toContain("approved template");
  });
  it("says plainly when none is chosen", () => {
    const n = whatsappNote(null);
    expect(n.templateName).toBeNull();
    expect(n.text).toContain("No template is chosen");
  });
});
