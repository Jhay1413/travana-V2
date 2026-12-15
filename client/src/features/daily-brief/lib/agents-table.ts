import type { AgentSortKey, BriefAgentRow, SortDirection } from "../types";

function metric(row: BriefAgentRow, key: AgentSortKey): number | string {
  switch (key) {
    case "name":
      return row.name.toLowerCase();
    case "tasks":
      // Overdue first, then how many are open.
      return row.tasks.overdue * 10_000 + row.tasks.open;
    case "tickets":
      return row.tickets.overdue * 10_000 + row.tickets.open;
    default:
      return row[key];
  }
}

/** A sorted copy. Ties keep the server's order (best bookings first), so a repeat click never reshuffles equals. */
export function sortAgents(rows: BriefAgentRow[], key: AgentSortKey, direction: SortDirection): BriefAgentRow[] {
  const sign = direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const x = metric(a.row, key);
      const y = metric(b.row, key);
      const cmp = typeof x === "string" && typeof y === "string" ? x.localeCompare(y) : Number(x) - Number(y);
      return cmp * sign || a.index - b.index;
    })
    .map((e) => e.row);
}

export type BestColumn = "enquiries" | "quotes" | "bookings";

/** The ids with the column's top figure; nobody when the top figure is 0. */
export function bestPerColumn(rows: BriefAgentRow[], column: BestColumn): Set<string> {
  const top = rows.reduce((m, r) => Math.max(m, r[column]), 0);
  return new Set(top > 0 ? rows.filter((r) => r[column] === top).map((r) => r.id) : []);
}

/** The first click on a column sorts the way that column reads best: names A-Z, figures highest first. */
export function nextSort(current: { key: AgentSortKey; direction: SortDirection }, clicked: AgentSortKey): { key: AgentSortKey; direction: SortDirection } {
  if (current.key === clicked) return { key: clicked, direction: current.direction === "asc" ? "desc" : "asc" };
  return { key: clicked, direction: clicked === "name" ? "asc" : "desc" };
}
