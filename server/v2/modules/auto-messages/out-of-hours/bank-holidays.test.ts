import { describe, expect, it } from "vitest";
import { easterSunday, isUkBankHoliday, ukBankHolidays } from "./bank-holidays";

const sorted = (year: number): string[] => [...ukBankHolidays(year)].sort();

describe("easterSunday", () => {
  it("matches known dates", () => {
    expect(easterSunday(2024)).toEqual({ m: 3, d: 31 });
    expect(easterSunday(2025)).toEqual({ m: 4, d: 20 });
    expect(easterSunday(2026)).toEqual({ m: 4, d: 5 });
    expect(easterSunday(2027)).toEqual({ m: 3, d: 28 });
  });
});

describe("ukBankHolidays", () => {
  it("lists the eight 2026 days", () => {
    expect(sorted(2026)).toEqual([
      "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
    ]);
  });

  it("moves New Year's Day off a weekend", () => {
    expect(isUkBankHoliday("2022-01-03")).toBe(true); // 1 Jan 2022 was a Saturday
    expect(isUkBankHoliday("2022-01-01")).toBe(false);
    expect(isUkBankHoliday("2023-01-02")).toBe(true); // 1 Jan 2023 was a Sunday
  });

  it("substitutes Christmas and Boxing Day for every weekday arrangement", () => {
    // 2027: Christmas on a Saturday
    expect(sorted(2027).filter((d) => d.startsWith("2027-12"))).toEqual(["2027-12-27", "2027-12-28"]);
    // 2022: Christmas on a Sunday
    expect(sorted(2022).filter((d) => d.startsWith("2022-12"))).toEqual(["2022-12-26", "2022-12-27"]);
    // 2020: Christmas on a Friday, Boxing Day on a Saturday
    expect(sorted(2020).filter((d) => d.startsWith("2020-12"))).toEqual(["2020-12-25", "2020-12-28"]);
    // 2024: Wednesday and Thursday
    expect(sorted(2024).filter((d) => d.startsWith("2024-12"))).toEqual(["2024-12-25", "2024-12-26"]);
  });

  it("knows the one-off changes", () => {
    expect(isUkBankHoliday("2022-06-02")).toBe(true);
    expect(isUkBankHoliday("2022-06-03")).toBe(true);
    expect(isUkBankHoliday("2022-05-30")).toBe(false);
    expect(isUkBankHoliday("2022-09-19")).toBe(true);
    expect(isUkBankHoliday("2023-05-08")).toBe(true);
    expect(isUkBankHoliday("2020-05-08")).toBe(true);
    expect(isUkBankHoliday("2020-05-04")).toBe(false);
  });

  it("is false for ordinary days and bad input", () => {
    expect(isUkBankHoliday("2026-06-10")).toBe(false);
    expect(isUkBankHoliday("nonsense")).toBe(false);
  });
});
