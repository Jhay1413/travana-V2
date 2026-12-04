import { describe, expect, it } from "vitest";
import { AFTER_ITINERARY, ARRIVAL_TRANSFER, BEFORE_FLIGHT, clockOrEmpty, transferSection } from "./itinerary-rank";

describe("transferSection", () => {
  it("puts a transfer to the airport before the flight, from the airport after landing, others after the itinerary", () => {
    expect(transferSection("Hotel", "Manchester Airport")).toBe(BEFORE_FLIGHT);
    expect(transferSection("Rome Airport", "Hotel")).toBe(ARRIVAL_TRANSFER);
    expect(transferSection("Hotel", "Station")).toBe(AFTER_ITINERARY);
    expect(transferSection(null, undefined)).toBe(AFTER_ITINERARY);
  });
});

describe("clockOrEmpty", () => {
  it("reads the time as written and treats midnight or no time as date-only", () => {
    expect(clockOrEmpty("2026-12-01T12:30:00.000Z")).toBe("12:30");
    expect(clockOrEmpty("2026-12-01T00:00:00.000Z")).toBe("");
    expect(clockOrEmpty("2026-12-01")).toBe("");
    expect(clockOrEmpty(null)).toBe("");
  });
});
