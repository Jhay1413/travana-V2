import { describe, expect, it } from "vitest";
import { normaliseSupplierKey, stripLegalSuffix } from "./isell-supplier-name";

describe("normaliseSupplierKey", () => {
  it("lower-cases, strips legal suffixes and collapses whitespace", () => {
    expect(normaliseSupplierKey("Easyjet Holidays Limited")).toBe("easyjet holidays");
    expect(normaliseSupplierKey("  EASYJET   HOLIDAYS  Ltd. ")).toBe("easyjet holidays");
    expect(normaliseSupplierKey("Jet2.com Ltd")).toBe("jet2.com");
    expect(normaliseSupplierKey("Test Beds, Limited")).toBe("test beds");
  });
  it("keeps a name that merely starts with a suffix word, and is empty for nothing", () => {
    expect(normaliseSupplierKey("Limited Edition Travel")).toBe("limited edition travel");
    expect(normaliseSupplierKey(null)).toBe("");
    expect(normaliseSupplierKey("   ")).toBe("");
  });
  it("the same name typed differently gives the same key", () => {
    expect(normaliseSupplierKey("TUI UK Limited")).toBe(normaliseSupplierKey("tui uk  ltd"));
  });
});

describe("stripLegalSuffix", () => {
  it("strips up to three trailing suffixes", () => {
    expect(stripLegalSuffix("Easyjet Holidays Limited")).toBe("Easyjet Holidays");
  });
});
