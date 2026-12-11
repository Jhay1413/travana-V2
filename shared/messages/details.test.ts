import { describe, it, expect } from "vitest";
import { DETAIL_KEYS, DETAIL_LABELS, SAMPLE_VALUES, isGsmSafe } from "./details";

describe("detail labels and samples", () => {
  it("has a unique plain-words label and a sample for every key", () => {
    expect(DETAIL_KEYS).toHaveLength(12);
    const labels = DETAIL_KEYS.map((k) => DETAIL_LABELS[k]);
    expect(new Set(labels).size).toBe(12);
    for (const k of DETAIL_KEYS) expect(SAMPLE_VALUES[k].length).toBeGreaterThan(0);
    expect(DETAIL_LABELS.portal_link).toBe("Customer Hub link");
    expect(DETAIL_LABELS.shop_phone).toBe("Shop phone");
  });
});

describe("isGsmSafe", () => {
  it("accepts plain text, £ and extension characters", () => {
    expect(isGsmSafe("Hi Sarah, your quote is £450 [link] {ok}")).toBe(true);
    expect(isGsmSafe("Line one\nLine two")).toBe(true);
  });
  it("rejects em dash, curly quotes, emoji", () => {
    expect(isGsmSafe("a — b")).toBe(false);
    expect(isGsmSafe("it’s")).toBe(false);
    expect(isGsmSafe("hello 😀")).toBe(false);
  });
});
