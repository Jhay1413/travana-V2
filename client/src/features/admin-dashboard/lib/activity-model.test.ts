import { describe, expect, it } from "vitest";
import type { TeamActivityRow } from "../types";
import {
  ACTIVITY_COLUMNS,
  REPLY_TIMES_NOTE,
  RESPONSE_TIME_CELL,
  RESPONSE_TIME_HEADER,
  activitySubtitle,
  activityValueText,
  ariaSortFor,
  barWidthPct,
  buildActivityNotes,
  columnMax,
  isBestCell,
  notesColumns,
  sortActivityRows,
} from "./activity-model";

const a = (name: string, enquiries: number, quotesSent: number, followUpsDone: number, bookings: number): TeamActivityRow => ({
  id: name,
  name,
  isHomeworker: false,
  enquiries,
  quotesSent,
  followUpsDone,
  bookings,
  conversion: quotesSent ? bookings / quotesSent : 0,
});

const rows = [a("James", 16, 14, 22, 3), a("Tina", 13, 11, 17, 2), a("Sam", 8, 6, 8, 2), a("Priya", 5, 4, 6, 0)];

describe("sorting", () => {
  it("sorts descending by the chosen column", () => {
    expect(sortActivityRows(rows, "bookings").map((r) => r.name)).toEqual(["James", "Sam", "Tina", "Priya"]);
    expect(sortActivityRows(rows, "enquiries").map((r) => r.name)).toEqual(["James", "Tina", "Sam", "Priya"]);
    expect(sortActivityRows(rows, "conversion")[0].name).toBe("Sam");
  });

  it("sets aria-sort and the subtitle", () => {
    expect(ariaSortFor(true)).toBe("descending");
    expect(ariaSortFor(false)).toBe("none");
    expect(activitySubtitle("week", "followUpsDone")).toBe("Everyone, this week · sorted by follow-ups done");
  });
});

describe("best cell and bars", () => {
  it("marks the best figure, including ties", () => {
    expect(isBestCell(rows, "bookings", 3)).toBe(true);
    expect(isBestCell(rows, "bookings", 2)).toBe(false);
    expect(isBestCell(rows, "enquiries", 16)).toBe(true);
  });

  it("does not mark a best of 0", () => {
    const zero = [a("A", 0, 0, 0, 0), a("B", 0, 0, 0, 0)];
    expect(isBestCell(zero, "bookings", 0)).toBe(false);
    expect(isBestCell(zero, "conversion", 0)).toBe(false);
  });

  it("scales bars to the column max with a floor of 4", () => {
    expect(columnMax(rows, "enquiries")).toBe(16);
    expect(columnMax([a("A", 0, 0, 0, 0)], "enquiries")).toBe(1);
    expect(barWidthPct(8, 16)).toBe(50);
    expect(barWidthPct(0, 16)).toBe(4);
  });

  it("formats conversion as a whole percent", () => {
    expect(activityValueText("conversion", 0.2857)).toBe("29%");
    expect(activityValueText("bookings", 3)).toBe("3");
  });
});

describe("notes", () => {
  it("builds both notes with the reference wording", () => {
    const notes = buildActivityNotes(rows, "week");
    expect(notes.map((n) => n.title)).toEqual(["Best conversion", "Most follow-ups"]);
    expect(notes[0].text).toBe("Sam turns 33% of quotes into bookings this week.");
    expect(notes[1].text).toBe("James did 22 follow-ups this week.");
    expect(notes[0].tone).toBe("green");
    expect(notes[1].tone).toBe("blue");
  });

  it("hides a note when its figure is 0", () => {
    expect(buildActivityNotes([a("A", 3, 3, 0, 0)], "today")).toEqual([]);
    const only = buildActivityNotes([a("A", 3, 3, 1, 0)], "today");
    expect(only).toHaveLength(1);
    expect(only[0].text).toBe("A did 1 follow-up today.");
    expect(buildActivityNotes([], "month")).toEqual([]);
  });
});

describe("notesColumns", () => {
  it("matches the number of notes", () => {
    expect(notesColumns(3)).toBe(3);
    expect(notesColumns(2)).toBe(2);
    expect(notesColumns(1)).toBe(1);
    expect(notesColumns(0)).toBe(1);
  });
});

describe("reply times placeholder", () => {
  it("uses the design's header and the agreed muted wording, with no figures", () => {
    expect(RESPONSE_TIME_HEADER).toBe("Avg. response time");
    expect(RESPONSE_TIME_CELL).toBe("Coming soon");
    expect(REPLY_TIMES_NOTE).toBe("Reply times: coming soon");
    // Not a sortable column: it is not one of the data columns.
    expect(ACTIVITY_COLUMNS.map((c) => c.label)).not.toContain(RESPONSE_TIME_HEADER);
  });
});
