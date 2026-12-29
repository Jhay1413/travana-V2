import { describe, it, expect } from "vitest";
import { LEAD_SOURCES, LEAD_SOURCE_LABELS, LEAD_SOURCE_SHORT_LABELS, leadSourceLabel } from "./lead-source";
import { lead_source_enum } from "./schema";

describe("lead sources", () => {
  it("keeps the stored order, with Price match appended last", () => {
    expect(LEAD_SOURCES).toEqual(["SHOP", "FACEBOOK", "WHATSAPP", "INSTAGRAM", "PHONE_ENQUIRY", "PRICE_MATCH"]);
  });

  it("is the list the database enum is built from", () => {
    expect(lead_source_enum.enumValues).toEqual([...LEAD_SOURCES]);
  });

  it("has a label and a short label for every value", () => {
    for (const source of LEAD_SOURCES) {
      expect(LEAD_SOURCE_LABELS[source]).toBeTruthy();
      expect(LEAD_SOURCE_SHORT_LABELS[source]).toBeTruthy();
    }
    expect(leadSourceLabel("PRICE_MATCH")).toBe("Price match");
    expect(leadSourceLabel("PHONE_ENQUIRY")).toBe("Phone enquiry");
    expect(leadSourceLabel("PHONE_ENQUIRY", LEAD_SOURCE_SHORT_LABELS)).toBe("Phone");
  });

  it("returns null for nothing or an unknown value", () => {
    for (const value of [null, undefined, "", "UNKNOWN", "toString"]) expect(leadSourceLabel(value)).toBeNull();
  });
});
