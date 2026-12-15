import { describe, expect, it } from "vitest";
import type { BriefAgentRow } from "../types";
import { bestPerColumn, nextSort, sortAgents } from "./agents-table";

function agent(id: string, name: string, over: Partial<BriefAgentRow> = {}): BriefAgentRow {
  return {
    id,
    name,
    avatarUrl: null,
    base: "Leeds",
    enquiries: 0,
    quotes: 0,
    bookings: 0,
    lost: 0,
    tasks: { open: 0, overdue: 0 },
    tickets: { open: 0, overdue: 0 },
    lateItems: [],
    ...over,
  };
}

const rows = [
  agent("a", "Zoe", { bookings: 1, tasks: { open: 5, overdue: 0 } }),
  agent("b", "Amy", { bookings: 3, tasks: { open: 1, overdue: 2 } }),
  agent("c", "Max", { bookings: 3, tasks: { open: 9, overdue: 1 } }),
];

describe("agents table", () => {
  it("sorts by a figure and by name", () => {
    expect(sortAgents(rows, "bookings", "desc").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortAgents(rows, "name", "asc").map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortAgents(rows, "name", "desc").map((r) => r.id)).toEqual(["a", "c", "b"]);
  });

  it("sorts tasks by overdue first, then open", () => {
    expect(sortAgents(rows, "tasks", "desc").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });

  it("keeps the incoming order for ties and does not change the input", () => {
    const sorted = sortAgents(rows, "bookings", "asc");
    expect(sorted.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(rows.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("marks every agent tied on the top figure, and nobody when the top is 0", () => {
    expect([...bestPerColumn(rows, "bookings")].sort()).toEqual(["b", "c"]);
    expect(bestPerColumn(rows, "enquiries").size).toBe(0);
  });

  it("starts names A-Z and figures highest first, then flips on a repeat click", () => {
    expect(nextSort({ key: "bookings", direction: "desc" }, "name")).toEqual({ key: "name", direction: "asc" });
    expect(nextSort({ key: "name", direction: "asc" }, "quotes")).toEqual({ key: "quotes", direction: "desc" });
    expect(nextSort({ key: "quotes", direction: "desc" }, "quotes")).toEqual({ key: "quotes", direction: "asc" });
  });
});
