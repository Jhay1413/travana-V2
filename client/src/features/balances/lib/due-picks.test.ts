import { describe, expect, it } from "vitest";
import { latestAllowedDue, moveIntro, newDueHelp, newDueProblem, quickPicks, tooLateToMove } from "./due-picks";

const TODAY = "2026-12-15";
const TRAVEL = "2027-02-10";
const LATEST = "2027-01-27";

describe("latest allowed due date", () => {
  it("is 2 weeks before travel", () => {
    expect(latestAllowedDue(TRAVEL)).toBe(LATEST);
  });

  it("is too late once that day is today or gone", () => {
    expect(tooLateToMove("2026-12-29", TODAY)).toBe(true);
    expect(tooLateToMove("2026-12-30", TODAY)).toBe(false);
    expect(tooLateToMove("2026-12-20", TODAY)).toBe(true);
  });
});

describe("quickPicks", () => {
  it("counts from today when the due date has passed", () => {
    const picks = quickPicks(TODAY, "2026-12-10", LATEST);
    expect(picks.map((p) => [p.key, p.date, p.off])).toEqual([
      ["week1", "2026-12-22", false],
      ["week2", "2026-12-29", false],
      ["latest", LATEST, false],
    ]);
    expect(picks[0]?.label).toBe("+ 1 week: 22 Dec");
    expect(picks[2]?.label).toBe("Latest allowed: 27 Jan");
  });

  it("counts from a due date that is still ahead", () => {
    const picks = quickPicks(TODAY, "2026-12-20", LATEST);
    expect(picks[0]?.date).toBe("2026-12-27");
    expect(picks[1]?.date).toBe("2027-01-03");
  });

  it("switches a pick off when it is past the latest allowed day, and drops the date from its label", () => {
    const picks = quickPicks(TODAY, "2027-01-20", LATEST);
    expect(picks[0]).toMatchObject({ date: LATEST, off: false });
    expect(picks[1]).toMatchObject({ date: "2027-02-03", off: true, label: "+ 2 weeks" });
  });

  it("switches every pick off when there is no time left", () => {
    const picks = quickPicks(TODAY, "2026-12-10", "2026-12-15");
    expect(picks.every((p) => p.off)).toBe(true);
  });
});

describe("moveIntro", () => {
  it("states the window", () => {
    expect(moveIntro({ dueDate: "2026-12-17", travelDate: TRAVEL, today: TODAY })).toBe(
      "Balance due Thu 17 Dec 2026. They travel Wed 10 Feb 2027, so the latest you can move it to is Wed 27 Jan 2027.",
    );
  });

  it("says it is too late when travel is less than 2 weeks away", () => {
    const text = moveIntro({ dueDate: "2026-12-05", travelDate: "2026-12-24", today: TODAY });
    expect(text).toContain("too late to move the date");
    expect(text).toContain("Thu 24 Dec 2026");
  });
});

describe("newDueHelp", () => {
  it("asks for a date after today until one is picked", () => {
    expect(newDueHelp("", TRAVEL, TODAY)).toBe("Pick a date after today");
    expect(newDueHelp(TODAY, TRAVEL, TODAY)).toBe("Pick a date after today");
  });

  it("counts the days left before they travel", () => {
    expect(newDueHelp("2026-12-31", TRAVEL, TODAY)).toBe("Thu 31 Dec 2026, 41 days before they travel");
    expect(newDueHelp("2027-02-09", TRAVEL, TODAY)).toBe("Tue 9 Feb 2027, 1 day before they travel");
  });
});

describe("newDueProblem", () => {
  const base = { dueDate: "2026-12-17", travelDate: TRAVEL, today: TODAY };

  it("wants a date after today", () => {
    expect(newDueProblem({ ...base, newDue: "" })).toBe("Pick a new date after today.");
    expect(newDueProblem({ ...base, newDue: TODAY })).toBe("Pick a new date after today.");
    expect(newDueProblem({ ...base, newDue: "2026-12-10" })).toBe("Pick a new date after today.");
  });

  it("refuses the date it already has", () => {
    expect(newDueProblem({ ...base, newDue: "2026-12-17" })).toBe("That is already the due date.");
  });

  it("refuses a date later than 2 weeks before travel, and allows that day itself", () => {
    expect(newDueProblem({ ...base, newDue: "2027-01-28" })).toBe("The balance must be paid by Wed 27 Jan 2027, 2 weeks before they travel.");
    expect(newDueProblem({ ...base, newDue: LATEST })).toBeNull();
  });

  it("allows an earlier date as long as it is after today", () => {
    expect(newDueProblem({ ...base, newDue: "2026-12-16" })).toBeNull();
  });
});
