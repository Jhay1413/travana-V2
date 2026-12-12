import { describe, expect, it } from "vitest";
import { ALL_OPTION, ticketEmpty, ticketStatusLine } from "./ticket-rows";

const ALL = { show: "all", query: "", operator: ALL_OPTION } as const;

describe("copy", () => {
  it("writes the status line with singular and plural verbs", () => {
    expect(ticketStatusLine({ total: 12, done: 1, todo: 11, noPassport: 6, leavingSoon: 2 })).toBe(
      "12 departures · 1 completed · 6 still need passport info · 2 leave in the next 3 days and are not complete",
    );
    expect(ticketStatusLine({ total: 1, done: 0, todo: 1, noPassport: 0, leavingSoon: 1 })).toBe(
      "1 departure · 0 completed · 0 still need passport info · 1 leaves in the next 3 days and is not complete",
    );
  });
  it("picks the empty state", () => {
    expect(ticketEmpty({ ...ALL, show: "todo" }).title).toBe("Everything is done");
    expect(ticketEmpty({ ...ALL, show: "todo", query: "x" }).title).toBe("No trips match");
    expect(ticketEmpty({ ...ALL, show: "todo", operator: "TUI" }).title).toBe("No trips match");
    expect(ticketEmpty({ ...ALL, show: "done" }).title).toBe("No trips match");
  });
});
