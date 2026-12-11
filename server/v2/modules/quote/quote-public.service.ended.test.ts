import { describe, it, expect } from "vitest";
import { blockFor, linkHasEnded } from "./quote-public.service";
import { BLOCK_MESSAGES } from "./quote-public.types";
import type { QuoteAccessRow } from "./quote-public.types";

const NOW = new Date("2026-12-10T12:00:00Z");
const open: QuoteAccessRow = {
  visible: true, isBooked: false, clientDeleted: false, dateExpiry: null, linkValidUntil: null,
  agencyName: "Tinas Travel", agencyLogoUrl: null, agencySettings: { profile: { phone: "0191 594 7999", email: "hi@tinas.test" } },
};

describe("linkHasEnded", () => {
  it("never ends without an end date (quotes sent before go-live)", () => {
    expect(linkHasEnded(null, NOW)).toBe(false);
    expect(linkHasEnded(undefined, NOW)).toBe(false);
  });
  it("ends once the date has passed, not before", () => {
    expect(linkHasEnded(new Date("2026-12-10T12:00:01Z"), NOW)).toBe(false);
    expect(linkHasEnded(new Date("2026-12-10T12:00:00Z"), NOW)).toBe(true);
    expect(linkHasEnded("2026-12-01T00:00:00Z", NOW)).toBe(true);
  });
  it("treats an unreadable date as not ended", () => {
    expect(linkHasEnded("not a date", NOW)).toBe(false);
  });
});

describe("blockFor with a link end date", () => {
  it("opens when no end date is set, however old the quote", () => {
    expect(blockFor({ ...open, linkValidUntil: null }, NOW)).toBeNull();
    expect(blockFor({ ...open, linkValidUntil: undefined }, NOW)).toBeNull();
  });
  it("opens before the end date", () => {
    expect(blockFor({ ...open, linkValidUntil: new Date("2026-12-11T00:00:00Z") }, NOW)).toBeNull();
  });
  it("answers ENDED with only the agency's contact once the date has passed", () => {
    const block = blockFor({ ...open, linkValidUntil: new Date("2026-12-09T00:00:00Z") }, NOW);
    expect(block?.code).toBe("ENDED");
    expect(Object.keys(block ?? {}).sort()).toEqual(["agency", "code"]);
    expect(block?.agency).toMatchObject({ name: "Tinas Travel", phone: "0191 594 7999", email: "hi@tinas.test" });
    expect(BLOCK_MESSAGES.ENDED).toBe("This link has ended. Please contact the agency for an up-to-date quote.");
  });
  it("still says UNAVAILABLE or BOOKED first: an ended link reveals nothing extra about a hidden or booked quote", () => {
    const past = new Date("2026-12-09T00:00:00Z");
    expect(blockFor({ ...open, visible: false, linkValidUntil: past }, NOW)?.code).toBe("UNAVAILABLE");
    expect(blockFor({ ...open, clientDeleted: true, linkValidUntil: past }, NOW)?.code).toBe("UNAVAILABLE");
    expect(blockFor({ ...open, isBooked: true, linkValidUntil: past }, NOW)?.code).toBe("BOOKED");
    expect(blockFor(null, NOW)?.code).toBe("UNAVAILABLE");
  });
});
