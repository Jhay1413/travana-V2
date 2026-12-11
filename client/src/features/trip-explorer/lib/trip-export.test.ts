import { describe, expect, it } from "vitest";
import { exportCounts, exportMessage } from "./trip-export";

describe("export headers", () => {
  it("reads the row count and the truncated flag", () => {
    expect(exportCounts("42", "0")).toEqual({ rows: 42, truncated: false });
    expect(exportCounts(5000, "1")).toEqual({ rows: 5000, truncated: true });
  });

  it("treats missing or odd headers as unknown", () => {
    expect(exportCounts(undefined, undefined)).toEqual({ rows: null, truncated: false });
    expect(exportCounts("abc", "0").rows).toBeNull();
    expect(exportCounts("-3", "0").rows).toBeNull();
  });
});

describe("export message", () => {
  it("uses the real count the server wrote", () => {
    expect(exportMessage({ rows: 12, truncated: false }, 99)).toBe("CSV with 12 rows downloaded.");
    expect(exportMessage({ rows: 1, truncated: false }, 99)).toBe("CSV with 1 row downloaded.");
    expect(exportMessage({ rows: 0, truncated: false }, 99)).toBe("CSV with 0 rows downloaded.");
  });

  it("says so when the cap cut the file", () => {
    expect(exportMessage({ rows: 5000, truncated: true }, 0)).toBe("CSV with the first 5,000 rows downloaded.");
  });

  it("falls back to the caller's count when the header is missing", () => {
    expect(exportMessage({ rows: null, truncated: false }, 3)).toBe("CSV with 3 rows downloaded.");
  });
});
