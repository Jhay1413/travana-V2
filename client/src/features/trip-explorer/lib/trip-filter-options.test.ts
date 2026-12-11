import { describe, expect, it } from "vitest";
import { PRICE_RANGE_ERROR, priceRangeError } from "./trip-filter-options";

describe("priceRangeError", () => {
  it("refuses From above To with the agreed wording", () => {
    expect(PRICE_RANGE_ERROR).toBe("From must not be more than To.");
    expect(priceRangeError(500, 100)).toBe(PRICE_RANGE_ERROR);
  });

  it("accepts equal bounds, open-ended ranges and no range", () => {
    expect(priceRangeError(100, 100)).toBeNull();
    expect(priceRangeError(100, null)).toBeNull();
    expect(priceRangeError(null, 100)).toBeNull();
    expect(priceRangeError(null, null)).toBeNull();
    expect(priceRangeError(0, 0)).toBeNull();
  });
});
