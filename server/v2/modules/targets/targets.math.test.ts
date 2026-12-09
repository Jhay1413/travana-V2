import { describe, expect, it } from "vitest";
import { averageWindow, summariseAverage } from "./targets.math";

describe("averageWindow (London, the last 12 months ending today inclusive)", () => {
  it("runs from the day after today's date a year ago to today", () => {
    const w = averageWindow(new Date("2026-12-08T12:00:00Z"));
    expect(w.from).toBe("2025-12-09");
    expect(w.to).toBe("2026-12-08");
  });

  it("a booking exactly 12 months ago today is just outside; the day after is in; tomorrow is out", () => {
    const w = averageWindow(new Date("2026-12-08T12:00:00Z"));
    const inWindow = (iso: string) => new Date(iso) >= w.start && new Date(iso) < w.end;
    expect(inWindow("2025-12-08T12:00:00Z")).toBe(false);
    expect(inWindow("2025-12-09T00:00:00Z")).toBe(true); // London midnight in December is UTC
    expect(inWindow("2026-12-08T23:59:00Z")).toBe(true);
    expect(inWindow("2026-12-09T00:00:00Z")).toBe(false); // future-dated
  });

  it("uses London days: just after midnight in summer is already the next London day", () => {
    const w = averageWindow(new Date("2026-06-30T23:30:00Z")); // 00:30 on 1 July in London
    expect(w.to).toBe("2026-07-01");
    expect(w.from).toBe("2025-07-02");
    expect(w.start.toISOString()).toBe("2025-07-01T23:00:00.000Z"); // London midnight (BST)
  });

  it("29 February clamps to 28 February a year earlier", () => {
    const w = averageWindow(new Date("2028-02-29T12:00:00Z"));
    expect(w.from).toBe("2027-03-01");
    expect(w.to).toBe("2028-02-29");
  });
});

describe("summariseAverage", () => {
  const win = { from: "2025-12-09", to: "2026-12-08" };
  it("is the plain mean over every row given", () => {
    const a = summariseAverage([{ branchId: "b", userId: "u1", profit: 300, bookings: 2 }, { branchId: "b", userId: "u2", profit: 600, bookings: 4 }], win);
    expect(a).toEqual({ profitPerBooking: 150, bookingsCounted: 6, profitTotal: 900, ...win });
  });
  it("a person with one booking has that booking as their average", () => {
    expect(summariseAverage([{ branchId: "b", userId: "u", profit: 80, bookings: 1 }], win).profitPerBooking).toBe(80);
  });
  it("one huge booking distorts the mean (it is not trimmed)", () => {
    const a = summariseAverage([{ branchId: "b", userId: "u", profit: 9 * 100 + 10000, bookings: 10 }], win);
    expect(a.profitPerBooking).toBe(1090);
  });
  it("has no average with no bookings, or when the mean is zero or negative, but still reports the count", () => {
    expect(summariseAverage([], win)).toMatchObject({ profitPerBooking: null, bookingsCounted: 0 });
    expect(summariseAverage([{ branchId: "b", userId: "u", profit: 0, bookings: 3 }], win)).toMatchObject({ profitPerBooking: null, bookingsCounted: 3 });
    expect(summariseAverage([{ branchId: "b", userId: "u", profit: -40, bookings: 2 }], win)).toMatchObject({ profitPerBooking: null, bookingsCounted: 2 });
  });
  it("a negative-profit booking pulls the mean down but a positive total still works", () => {
    expect(summariseAverage([{ branchId: "b", userId: "u", profit: 100 - 50, bookings: 2 }], win).profitPerBooking).toBe(25);
  });
});

import { pickSellers } from "./targets.math";

describe("pickSellers: who sells in a shop", () => {
  const m = (userId: string, orgRole: string, branchId = "s1") => ({ branchId, userId, name: ` ${userId} `, orgRole });

  it("includes agents and a manager or owner who also holds the agent role; excludes one who cannot sell", () => {
    const out = pickSellers(
      [m("agent", "agent"), m("mgrSells", "branch_manager"), m("mgrNo", "branch_manager"), m("owner", "org_admin"), m("social", "social_media_manager"), m("ref", "referral")],
      new Set(["mgrSells"]),
    );
    expect(out.map((s) => s.userId)).toEqual(["agent", "mgrSells"]);
    expect(out[0].name).toBe("agent");
  });

  it("an org admin who also holds the agent role sells", () => {
    expect(pickSellers([m("owner", "org_admin")], new Set(["owner"])).map((s) => s.userId)).toEqual(["owner"]);
  });

  it("a person in two shops is a seller in each, independently", () => {
    const out = pickSellers([m("p", "agent", "s1"), m("p", "agent", "s2")], new Set());
    expect(out.map((s) => `${s.branchId}:${s.userId}`)).toEqual(["s1:p", "s2:p"]);
  });
});
