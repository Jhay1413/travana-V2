import { describe, expect, it } from "vitest";
import {
  STATUS_META,
  agentOptions,
  bucketTiles,
  bulkButton,
  chaseButton,
  collectedText,
  emptyText,
  OPENING_BALANCE_FILTER,
  filterChips,
  heroSub,
  isOwing,
  listTitle,
  toggleBucket,
} from "./status";
import { summary } from "./test-data";

describe("isOwing", () => {
  it("is true for the four due buckets only", () => {
    expect(isOwing("overdue")).toBe(true);
    expect(isOwing("week")).toBe(true);
    expect(isOwing("month")).toBe(true);
    expect(isOwing("later")).toBe(true);
    expect(isOwing("paid")).toBe(false);
    expect(isOwing("no_total")).toBe(false);
  });
});

describe("STATUS_META", () => {
  it("has the design's pill words and colours", () => {
    expect(STATUS_META.overdue).toMatchObject({ label: "Overdue", bg: "#FEE2E2", fg: "#B91C1C" });
    expect(STATUS_META.week.label).toBe("Due this week");
    expect(STATUS_META.month.label).toBe("Due within a month");
    expect(STATUS_META.later.label).toBe("Due later");
    expect(STATUS_META.paid).toMatchObject({ label: "Paid in full", bg: "#D1FAE5" });
    expect(STATUS_META.no_total.label).toBe("No price set");
  });
});

describe("bucketTiles", () => {
  it("shows money, bookings and how many overdue ones travel within 2 weeks", () => {
    const tiles = bucketTiles(summary(), "all");
    expect(tiles.map((t) => t.key)).toEqual(["overdue", "week", "month", "later"]);
    expect(tiles[0]).toMatchObject({ value: "£4,200", sub: "3 bookings · 1 travel within 2 weeks", subColor: "#B91C1C", pressed: false });
    expect(tiles[1]).toMatchObject({ value: "£3,000", sub: "2 bookings", subColor: "#4B5563" });
    expect(tiles[2]?.value).toBe("£5,145.50");
  });

  it("says None for an empty bucket and omits the travel note when nobody travels soon", () => {
    const s = summary();
    const tiles = bucketTiles({ ...s, buckets: { ...s.buckets, overdue: { pence: 10000, count: 1, travelWithin14: 0 } } }, "all");
    expect(tiles[0]?.sub).toBe("1 booking");
    expect(tiles[3]).toMatchObject({ sub: "None", value: "£0" });
  });

  it("leaves Due later as a figure with no filter behind it", () => {
    expect(bucketTiles(summary(), "due").map((t) => t.filter)).toEqual(["overdue", "week", "month", null]);
  });

  it("marks the pressed tile", () => {
    const tiles = bucketTiles(summary(), "week");
    expect(tiles.map((t) => t.pressed)).toEqual([false, true, false, false]);
  });

  it("clears back to Balances due when the active tile is pressed again", () => {
    expect(toggleBucket("week", "week")).toBe("due");
    expect(toggleBucket("all", "week")).toBe("week");
    expect(toggleBucket("paid", "overdue")).toBe("overdue");
  });
});

describe("filterChips and agentOptions", () => {
  it("has six filters in order with their counts; Balances due is overdue + week + month", () => {
    const chips = filterChips(summary(), "overdue");
    expect(chips.map((c) => c.label)).toEqual(["Balances due 10", "Overdue 3", "This week 2", "Within a month 5", "All owing 13", "Paid in full 4"]);
    expect(chips.map((c) => c.value)).toEqual(["due", "overdue", "week", "month", "all", "paid"]);
    expect(chips.filter((c) => c.pressed).map((c) => c.value)).toEqual(["overdue"]);
  });

  it("sorts the agents by name without changing the summary", () => {
    const s = summary();
    expect(agentOptions(s.agents).map((a) => a.name)).toEqual(["Priya", "Sam"]);
    expect(s.agents[0]?.name).toBe("Sam");
  });
});

describe("chaseButton", () => {
  it("is green for the 1st, amber for the 2nd and red for the final reminder", () => {
    expect(chaseButton(1)).toMatchObject({ stage: 1, done: false, label: "Send 1st reminder", bg: "#047857", fg: "#FFFFFF" });
    expect(chaseButton(2)).toMatchObject({ label: "Send 2nd reminder", bg: "#F59E0B", fg: "#1F2D44" });
    expect(chaseButton(3)).toMatchObject({ label: "Send final reminder", bg: "#B91C1C" });
  });

  it("is done once all three have gone", () => {
    expect(chaseButton(null)).toMatchObject({ stage: null, done: true, label: "Final reminder sent", bg: "#FEF2F2", fg: "#B91C1C" });
  });
});

describe("bulkButton", () => {
  it("asks first, then confirms with the count", () => {
    expect(bulkButton({ eligible: 3, willSend: 3 }, false)).toEqual({ label: "Send next reminder to every overdue client (3)", disabled: false, confirming: false });
    expect(bulkButton({ eligible: 3, willSend: 3 }, true)).toEqual({ label: "Yes, send 3 reminders", disabled: false, confirming: true });
    expect(bulkButton({ eligible: 1, willSend: 1 }, true).label).toBe("Yes, send 1 reminder");
  });

  it("says the first 200 of N when more than the cap are waiting", () => {
    expect(bulkButton({ eligible: 250, willSend: 200 }, true).label).toBe("Yes, send to the first 200 of 250");
    expect(bulkButton({ eligible: 200, willSend: 200 }, true).label).toBe("Yes, send 200 reminders");
    expect(bulkButton({ eligible: 250, willSend: 200 }, false).label).toBe("Send next reminder to every overdue client (200)");
  });

  it("is off when nobody is left to chase, even if a confirm was pending", () => {
    expect(bulkButton({ eligible: 0, willSend: 0 }, true)).toEqual({ label: "Every overdue client has had their final reminder", disabled: true, confirming: false });
  });
});

describe("hero text", () => {
  it("sums up the money and what is overdue", () => {
    expect(heroSub(summary())).toBe("across 12 bookings · £4,200 of it overdue");
    expect(heroSub(summary({ overdueCount: 0, overduePence: 0, owingCount: 1 }))).toBe("across 1 booking · nothing overdue");
  });

  it("says what was collected this month", () => {
    expect(collectedText(summary())).toBe("£21,460 collected so far in December");
  });
});

describe("list wording", () => {
  it("titles each filter", () => {
    expect(listTitle("due")).toBe("Balances due");
    expect(listTitle("all")).toBe("Every balance still owing");
    expect(listTitle("overdue")).toBe("Overdue");
    expect(listTitle("paid")).toBe("Paid in full");
  });

  it("has an empty message per filter", () => {
    expect(emptyText("paid")).toBe("Nothing paid in full yet.");
    expect(emptyText("overdue")).toBe("Nothing to chase here.");
    expect(emptyText("month")).toBe("Nothing to chase here.");
    expect(emptyText("due", true)).toBe("No balances match those filters.");
    expect(emptyText("paid", true)).toBe("No balances match those filters.");
  });
});

describe("OPENING_BALANCE_FILTER", () => {
  it("opens the page on Within a month, and pressing that tile again clears to Balances due", () => {
    expect(OPENING_BALANCE_FILTER).toBe("month");
    expect(toggleBucket(OPENING_BALANCE_FILTER, "month")).toBe("due");
  });
});
