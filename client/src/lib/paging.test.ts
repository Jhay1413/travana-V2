import { describe, expect, it } from "vitest";
import { clampPage, pageCount, pageText } from "./paging";

describe("paging", () => {
  it("writes 'Showing x to y of n', or '0 results'", () => {
    expect(pageText(1, 25, 54)).toBe("Showing 1 to 25 of 54");
    expect(pageText(3, 25, 54)).toBe("Showing 51 to 54 of 54");
    expect(pageText(1, 25, 0)).toBe("0 results");
  });

  it("counts pages, never fewer than one", () => {
    expect(pageCount(54, 25)).toBe(3);
    expect(pageCount(50, 25)).toBe(2);
    expect(pageCount(0, 25)).toBe(1);
  });

  it("keeps a page inside 1..last", () => {
    expect(clampPage(9, 54, 25)).toBe(3);
    expect(clampPage(0, 54, 25)).toBe(1);
    expect(clampPage(2, 54, 25)).toBe(2);
  });
});
