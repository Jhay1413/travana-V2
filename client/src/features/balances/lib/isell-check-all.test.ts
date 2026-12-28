import { describe, expect, it } from "vitest";
import { minutesText, previewSummary, resultToast, skippedPhrases } from "./isell-check-all";
import type { IsellCheckAllResult } from "../types";

const result = (over: Partial<IsellCheckAllResult> = {}): IsellCheckAllResult => ({
  queued: 120,
  skipped: { noHaysRef: 2, notLive: 0, checkedToday: 5, recentlyRequested: 1 },
  total: 128,
  estimatedMinutes: 6,
  overCap: false,
  maxPerPress: 2000,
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
    expect(skippedPhrases(result({ skipped: { noHaysRef: 0, notLive: 0, checkedToday: 0, recentlyRequested: 0 } }))).toEqual([]);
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

  it("offers no confirm over the cap", () => {
    const s = previewSummary(result({ queued: 2500, overCap: true }));
    expect(s.canConfirm).toBe(false);
    expect(s.headline).toContain("more than the 2000 allowed");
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
