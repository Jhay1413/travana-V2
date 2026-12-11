import { describe, expect, it } from "vitest";
import { isQuietTime, nextQuietEnd } from "./quiet-hours.window";

const z = (iso: string): Date => new Date(iso);

describe("isQuietTime (UK wall-clock)", () => {
  it("winter (UK = UTC): boundary minutes", () => {
    expect(isQuietTime(z("2026-02-11T20:59:00Z"))).toBe(false);
    expect(isQuietTime(z("2026-02-11T21:00:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-02-12T07:59:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-02-12T08:00:00Z"))).toBe(false);
  });
  it("summer (UK = UTC+1): the same wall-clock boundaries, an hour earlier in UTC", () => {
    expect(isQuietTime(z("2026-06-10T19:59:00Z"))).toBe(false); // 20:59 BST
    expect(isQuietTime(z("2026-06-10T20:00:00Z"))).toBe(true); // 21:00 BST
    expect(isQuietTime(z("2026-06-11T06:59:00Z"))).toBe(true); // 07:59 BST
    expect(isQuietTime(z("2026-06-11T07:00:00Z"))).toBe(false); // 08:00 BST
  });
  it("is quiet at midnight and through the small hours, not at midday", () => {
    expect(isQuietTime(z("2026-02-11T00:00:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-02-11T03:30:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-02-11T12:00:00Z"))).toBe(false);
  });
  it("follows the clock changes", () => {
    // Spring forward 29 March 2026: 07:30Z is 08:30 BST (open), 06:30Z is 07:30 BST (quiet).
    expect(isQuietTime(z("2026-03-29T06:30:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-03-29T07:30:00Z"))).toBe(false);
    // Fall back 25 October 2026: 07:30Z is 07:30 GMT (quiet), 08:00Z is 08:00 GMT (open).
    expect(isQuietTime(z("2026-10-25T07:30:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-10-25T08:00:00Z"))).toBe(false);
    // 20:30Z on 24 October is 21:30 BST (quiet); 20:30Z on 25 October is 20:30 GMT (not quiet).
    expect(isQuietTime(z("2026-10-24T20:30:00Z"))).toBe(true);
    expect(isQuietTime(z("2026-10-25T20:30:00Z"))).toBe(false);
  });
});

describe("nextQuietEnd", () => {
  it("evening: tomorrow 08:00", () => {
    expect(nextQuietEnd(z("2026-02-11T21:00:00Z")).toISOString()).toBe("2026-02-12T08:00:00.000Z");
    expect(nextQuietEnd(z("2026-06-10T22:30:00Z")).toISOString()).toBe("2026-06-11T07:00:00.000Z");
  });
  it("small hours: this morning at 08:00", () => {
    expect(nextQuietEnd(z("2026-02-12T03:00:00Z")).toISOString()).toBe("2026-02-12T08:00:00.000Z");
    expect(nextQuietEnd(z("2026-02-12T07:59:00Z")).toISOString()).toBe("2026-02-12T08:00:00.000Z");
    expect(nextQuietEnd(z("2026-06-11T06:59:00Z")).toISOString()).toBe("2026-06-11T07:00:00.000Z");
  });
  it("is always strictly after the instant", () => {
    expect(nextQuietEnd(z("2026-02-12T08:00:00Z")).toISOString()).toBe("2026-02-13T08:00:00.000Z");
  });
  it("across the clock changes", () => {
    // Saturday night 28 March (GMT) -> Sunday 29 March 08:00 BST = 07:00Z.
    expect(nextQuietEnd(z("2026-03-28T22:00:00Z")).toISOString()).toBe("2026-03-29T07:00:00.000Z");
    // Saturday night 24 October (BST) -> Sunday 25 October 08:00 GMT = 08:00Z.
    expect(nextQuietEnd(z("2026-10-24T21:00:00Z")).toISOString()).toBe("2026-10-25T08:00:00.000Z");
  });
});
