import { describe, expect, it } from "vitest";
import { buildTargetCard, type TargetCardInput } from "./target-card";

const base: TargetCardInput = { target: 10000, monthProfit: 2940, workingDaysLeft: 13, avgPerBooking: 183.75, monthName: "December" };

describe("buildTargetCard", () => {
  it("matches the reference example", () => {
    const m = buildTargetCard(base);
    expect(m.kind).toBe("progress");
    expect(m.title).toBe("December target");
    expect(m.chip).toBe("13 working days left");
    expect(m.pct).toBe(29);
    expect(m.dash).toBe("92 314");
    expect(m.ringOf).toBe("of £10,000");
    expect(m.ringAria).toBe("29% of target reached");
    expect(m.madeThisMonth).toBe("£2,940");
    expect(m.stillToMake).toBe("£7,060");
    expect(m.sentence).toEqual({
      lead: "That is about ",
      bold: "£543 a working day",
      tail: ", or roughly 3 bookings a day at your average of £183.75.",
    });
  });

  it("uses singular wording", () => {
    const m = buildTargetCard({ ...base, workingDaysLeft: 1, monthProfit: 9900, avgPerBooking: 500 });
    expect(m.chip).toBe("1 working day left");
    expect(m.sentence.tail).toBe(", or roughly 1 booking a day at your average of £500.00.");
  });

  it("omits the bookings clause when the average is 0", () => {
    const m = buildTargetCard({ ...base, avgPerBooking: 0 });
    expect(m.sentence.tail).toBe(".");
    expect(m.sentence.bold).toBe("£543 a working day");
  });

  it("handles no working days left", () => {
    const m = buildTargetCard({ ...base, workingDaysLeft: 0 });
    expect(m.chip).toBe("No working days left");
    expect(m.sentence.bold).toBe("£7,060 still to make");
  });

  it("shows target reached with a full ring", () => {
    const m = buildTargetCard({ ...base, monthProfit: 12000 });
    expect(m.kind).toBe("reached");
    expect(m.sentence.bold).toBe("Target reached");
    expect(m.ringFraction).toBe(1);
    expect(m.dash).toBe("314 314");
    expect(m.pct).toBe(120);
    expect(m.stillToMake).toBe("£0");
  });

  it("keeps the card with an empty ring when no target is set", () => {
    const m = buildTargetCard({ ...base, target: 0 });
    expect(m.kind).toBe("none");
    expect(m.pct).toBe(0);
    expect(m.dash).toBe("0 314");
    expect(m.ringOf).toBe("No target");
    expect(m.stillToMake).toBe("£0");
    expect(m.sentence.lead).toContain("No target");
  });

  it("never shows 100% while something is still to go", () => {
    const m = buildTargetCard({ ...base, monthProfit: 9960 });
    expect(m.pct).toBe(99);
    expect(m.kind).toBe("progress");
  });

  it("clamps a negative month to 0% but keeps the real money figure", () => {
    const m = buildTargetCard({ ...base, monthProfit: -250 });
    expect(m.pct).toBe(0);
    expect(m.ringFraction).toBe(0);
    expect(m.dash).toBe("0 314");
    expect(m.madeThisMonth).toBe("-£250");
  });
});
