import { describe, expect, it } from "vitest";
import { minutesText, previewSummary, resultToast, skippedPhrases } from "./isell-check-all";
import type { IsellCheckAllResult } from "../types";

const result = (over: Partial<IsellCheckAllResult> = {}): IsellCheckAllResult => ({
  queued: 120,
  skipped: { noHaysRef: 2, notLive: 0, checkedToday: 5, recentlyRequested: 1, alreadyWaiting: 0 },
  total: 128,
  estimatedMinutes: 6,
  leftForLater: 0,
  maxPerPress: 200,
  dailyLimit: 500,
  usedToday: 0,
  dailyLimitReached: false,
  ...over,
});

describe("minutesText", () => {
  it("never says less than 2 minutes", () => {
    expect(minutesText(0)).toBe("about 2 minutes");
    expect(minutesText(2)).toBe("about 2 minutes");
    expect(minutesText(6)).toBe("about 6 minutes");
  });
});

describe("skippedPhrases", () => {
  it("lists only the non-empty buckets", () => {
    expect(skippedPhrases(result())).toEqual(["5 checked today", "1 requested in the last 10 minutes", "2 without a HAY reference"]);
    expect(skippedPhrases(result({ skipped: { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0, alreadyWaiting: 0 } }))).toEqual([]);
  });
});

describe("previewSummary", () => {
  it("states the count, the skips and the estimate", () => {
    const s = previewSummary(result());
    expect(s.headline).toBe("120 unpaid bookings will be checked in iSell.");
    expect(s.skipped).toBe("Skipped: 5 checked today, 1 requested in the last 10 minutes, 2 without a HAY reference.");
    expect(s.time).toContain("about 6 minutes");
    expect(s.canConfirm).toBe(true);
  });

  it("uses the singular for one booking", () => {
    expect(previewSummary(result({ queued: 1, estimatedMinutes: 2 })).headline).toBe("1 unpaid booking will be checked in iSell.");
  });

  it("offers no confirm when nothing would be queued", () => {
    const none = previewSummary(result({ queued: 0 }));
    expect(none.canConfirm).toBe(false);
    expect(none.headline).toBe("Nothing needs checking right now.");
    expect(previewSummary(result({ queued: 0, total: 0 })).headline).toBe("There are no unpaid bookings to check.");
  });

  it("says how many go now and how many are left for later", () => {
    const s = previewSummary(result({ queued: 200, leftForLater: 140, usedToday: 100 }));
    expect(s.headline).toBe("200 of 340 will be checked now. Press again later or tomorrow for the rest.");
    expect(s.limit).toBe("Your daily limit is 500 checks. 100 used today.");
    expect(s.canConfirm).toBe(true);
  });

  it("says today's limit is used up and offers no confirm", () => {
    const s = previewSummary(result({ queued: 0, leftForLater: 40, usedToday: 500, dailyLimitReached: true }));
    expect(s.headline).toBe("Today's limit of 500 checks is used up. Try again tomorrow.");
    expect(s.canConfirm).toBe(false);
  });

  it("shows no limit line for an unlimited agency", () => {
    expect(previewSummary(result({ maxPerPress: null, dailyLimit: null })).limit).toBe("");
  });

  it("names the bookings still waiting to be read", () => {
    expect(skippedPhrases(result({ skipped: { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0, alreadyWaiting: 3 } }))).toEqual(["3 already waiting to be checked"]);
  });
});

describe("resultToast", () => {
  it("reports what was queued", () => {
    const t = resultToast(result());
    expect(t.title).toBe("120 bookings queued for iSell");
    expect(t.description).toContain("about 6 minutes");
  });

  it("says so when nothing was queued", () => {
    expect(resultToast(result({ queued: 0 })).title).toBe("Nothing to check");
  });
});
