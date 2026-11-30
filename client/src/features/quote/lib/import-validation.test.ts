import { describe, expect, it } from "vitest";
import type { ImportValidation } from "@/features/quote/api/use-page-capture-import";
import {
  aiFilledLabels,
  describeImportIssue,
  fieldLabel,
  getImportErrors,
  getMoneyFieldsNeedingAttention,
  hasImportErrors,
  hasImportPanel,
  withMoneyFieldsQuarantined,
} from "./import-validation";

const validation = (issues: ImportValidation["issues"]): ImportValidation => ({
  level: issues.some((i) => i.level === "error") ? "error" : issues.length ? "warn" : "ok",
  issues,
});

describe("getMoneyFieldsNeedingAttention", () => {
  it("returns nothing when there's no validation at all — an older/degraded response behaves as before", () => {
    expect(getMoneyFieldsNeedingAttention(undefined).size).toBe(0);
  });

  it("returns nothing when there are no issues", () => {
    expect(getMoneyFieldsNeedingAttention(validation([])).size).toBe(0);
  });

  it("flags a money field only when the issue is error-level", () => {
    const v = validation([
      { code: "PRICE_ZERO", level: "error", field: "sales_price", message: "m" },
    ]);
    expect(getMoneyFieldsNeedingAttention(v)).toEqual(new Set(["sales_price"]));
  });

  it("does not flag a money field on a warning — warnings still populate", () => {
    const v = validation([
      { code: "NIGHTS_SOURCE_CONFLICT", level: "warn", field: "no_of_nights", message: "m" },
    ]);
    expect(getMoneyFieldsNeedingAttention(v).size).toBe(0);
  });

  it("ignores an error on a non-money field", () => {
    const v = validation([
      { code: "DATE_OUT_OF_RANGE", level: "error", field: "travel_date", message: "m" },
    ]);
    expect(getMoneyFieldsNeedingAttention(v).size).toBe(0);
  });
});

describe("withMoneyFieldsQuarantined", () => {
  it("passes the quote through unchanged when there's no validation", () => {
    const quote = { sales_price: 1200, quote_title: "Best Deal" };
    expect(withMoneyFieldsQuarantined(quote, undefined)).toEqual(quote);
  });

  it("drops a money field that failed validation so it isn't auto-filled with a wrong number", () => {
    const quote = { sales_price: 0, price_per_person: 300, quote_title: "Best Deal" };
    const v = validation([{ code: "PRICE_ZERO", level: "error", field: "sales_price", message: "m" }]);
    const result = withMoneyFieldsQuarantined(quote, v);
    expect(result.sales_price).toBeUndefined();
    expect(result.price_per_person).toBe(300); // untouched — no error on this field
    expect(result.quote_title).toBe("Best Deal");
  });

  it.each(["PRICE_PARTY_MISMATCH", "PRICE_BELOW_PER_PERSON"])(
    "still fills the price on %s — the prices disagree, but the extracted number is kept",
    (code) => {
      const quote = { sales_price: 899, price_per_person: 899 };
      const v = validation([{ code, level: "error", field: "sales_price", message: "m" }]);
      expect(getMoneyFieldsNeedingAttention(v).size).toBe(0);
      expect(withMoneyFieldsQuarantined(quote, v)).toEqual(quote);
      expect(hasImportErrors(v)).toBe(true); // the error is still shown in the panel
    },
  );

  it("still blanks a zero price even when a mismatch is reported alongside it", () => {
    const quote = { sales_price: 0, price_per_person: 300 };
    const v = validation([
      { code: "PRICE_PARTY_MISMATCH", level: "error", field: "sales_price", message: "m" },
      { code: "PRICE_ZERO", level: "error", field: "sales_price", message: "m" },
    ]);
    expect(withMoneyFieldsQuarantined(quote, v).sales_price).toBeUndefined();
  });

  it("leaves money fields populated when the only issues are warnings", () => {
    const quote = { sales_price: 1200 };
    const v = validation([{ code: "NIGHTS_SOURCE_CONFLICT", level: "warn", field: "no_of_nights", message: "m" }]);
    expect(withMoneyFieldsQuarantined(quote, v)).toEqual(quote);
  });

  it("never blocks the import — non-money fields always come through even with errors elsewhere", () => {
    const quote = { sales_price: 0, quote_title: "Plaza Prague Hotel" };
    const v = validation([{ code: "PRICE_ZERO", level: "error", field: "sales_price", message: "m" }]);
    expect(withMoneyFieldsQuarantined(quote, v).quote_title).toBe("Plaza Prague Hotel");
  });
});

describe("describeImportIssue", () => {
  it("translates a known code into agent-facing copy, not the raw code", () => {
    const display = describeImportIssue({ code: "PRICE_ZERO", level: "error", field: "sales_price", message: "raw" });
    expect(display.text).not.toBe("raw");
    expect(display.text.toLowerCase()).toContain("re-capture");
  });

  it("tells the agent to re-capture with the panel/drawer open for CAPTURE_INCOMPLETE", () => {
    const display = describeImportIssue({ code: "CAPTURE_INCOMPLETE", level: "error", message: "raw" });
    expect(display.text.toLowerCase()).toContain("panel");
  });

  it("tells the agent to re-capture with the panel/drawer open for CRUISE_ITINERARY_MISSING", () => {
    const display = describeImportIssue({ code: "CRUISE_ITINERARY_MISSING", level: "warn", field: "itinerary", message: "raw" });
    expect(display.text.toLowerCase()).toContain("panel");
  });

  it("falls back to the server's own message for an unrecognised code", () => {
    const display = describeImportIssue({ code: "SOME_NEW_CODE", level: "warn", message: "server-provided text" });
    expect(display.text).toBe("server-provided text");
  });

  it("humanises a known field name", () => {
    expect(fieldLabel("sales_price")).toBe("Sales price");
  });

  it("falls back to the raw field string for an unknown field", () => {
    expect(fieldLabel("flights[0].departing_airport_name")).toBe("flights[0].departing_airport_name");
  });

  it("leaves the field label undefined when the issue carries no field", () => {
    expect(fieldLabel(undefined)).toBeUndefined();
  });
});

describe("import panel visibility (errors only)", () => {
  const warn = { level: "warn" as const, code: "NIGHTS_SOURCE_CONFLICT", message: "w", field: "no_of_nights" };
  const err = { level: "error" as const, code: "PRICE_ZERO", message: "e", field: "sales_price" };

  it("shows nothing for no validation, no issues, or warnings only", () => {
    expect(hasImportErrors(null)).toBe(false);
    expect(hasImportErrors(undefined)).toBe(false);
    expect(hasImportErrors(validation([]))).toBe(false);
    expect(hasImportErrors(validation([warn]))).toBe(false);
    expect(getImportErrors(validation([warn, warn]))).toEqual([]);
  });

  it("shows only the errors when errors and warnings are mixed", () => {
    const shown = getImportErrors(validation([warn, err]));
    expect(hasImportErrors(validation([warn, err]))).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0].level).toBe("error");
    expect(shown[0].fieldLabel).toBe("Sales price");
  });
});

describe('AI-read field labels', () => {
  const names = ['sales_price','price_per_person','travel_date','cruise_date','no_of_nights','accommodation','board_basis','room_type','departure_airport_name','departure_airport','arrival_airport_name','country','destination','resort','cruise_line','ship_name','cruise_title','cabin_type','embarkation','debarkation','itinerary'];

  it('labels every AI-fillable field name (none fall back to the raw key)', () => {
    for (const n of names) expect(fieldLabel(n)).not.toBe(n);
    expect(fieldLabel('cabin_type')).toBe('Cabin type');
    expect(fieldLabel('itinerary')).toBe('Itinerary');
  });

  it('shows one date label when both travel_date and cruise_date are listed', () => {
    expect(aiFilledLabels(['travel_date', 'cruise_date', 'sales_price'])).toEqual(['Travel date', 'Sales price']);
    expect(aiFilledLabels(['cruise_date'])).toEqual(['Cruise date']);
  });

  it('lists names that share a label once and falls back to the raw name when unknown', () => {
    expect(aiFilledLabels(['departure_airport', 'departure_airport_name'])).toEqual(['Departure airport']);
    expect(aiFilledLabels(['some_new_field'])).toEqual(['some_new_field']);
  });

  it('returns nothing for absent or empty input', () => {
    expect(aiFilledLabels(undefined)).toEqual([]);
    expect(aiFilledLabels(null)).toEqual([]);
    expect(aiFilledLabels([])).toEqual([]);
  });

  it('shows the panel for errors OR AI-filled fields', () => {
    const err = { level: 'error' as const, code: 'PRICE_ZERO', message: 'e', field: 'sales_price' };
    expect(hasImportPanel(null, undefined)).toBe(false);
    expect(hasImportPanel(validation([]), [])).toBe(false);
    expect(hasImportPanel(null, ['sales_price'])).toBe(true);
    expect(hasImportPanel(validation([err]), undefined)).toBe(true);
  });
});
