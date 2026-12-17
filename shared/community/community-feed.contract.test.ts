import { describe, it, expect } from "vitest";
import { communityPriceBucket, communityPricePerPerson, londonDay } from "./community-feed.contract";

describe("communityPricePerPerson", () => {
  it("is the price for per person (or no basis) and half for a total", () => {
    expect(communityPricePerPerson("499.00", "pp")).toBe("499.00");
    expect(communityPricePerPerson("499.00", null)).toBe("499.00");
    expect(communityPricePerPerson("1000.00", "total")).toBe("500.00");
    expect(communityPricePerPerson("999.99", "total")).toBe("500.00");
    expect(communityPricePerPerson("0.01", "total")).toBe("0.01");
  });
  it("is null with no price", () => {
    expect(communityPricePerPerson(null, "pp")).toBeNull();
    expect(communityPricePerPerson("", "total")).toBeNull();
  });
});

describe("communityPriceBucket", () => {
  it.each([
    ["0", "u300"], ["299.99", "u300"], ["300", "300"], ["599.99", "300"], ["600", "600"], ["999.99", "600"], ["1000", "1000"], ["5000", "1000"],
  ])("%s is in %s", (value, key) => {
    expect(communityPriceBucket(value)).toBe(key);
  });
  it("is null with no price", () => {
    expect(communityPriceBucket(null)).toBeNull();
    expect(communityPriceBucket("x")).toBeNull();
  });
});

describe("londonDay", () => {
  it("is the London calendar day (BST and GMT)", () => {
    expect(londonDay(new Date("2026-06-01T23:30:00Z"))).toBe("2026-06-02");
    expect(londonDay(new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-01");
  });
});
