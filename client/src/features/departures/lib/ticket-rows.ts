import type { TicketCounts, TicketShow } from "@shared/departures/departures-list.contract";

export type { TicketCounts, TicketShow };

export interface TicketFilters {
  show: TicketShow;
  query: string;
  /** Operator name, or "all". */
  operator: string;
}

export const ALL_OPTION = "all";

/** "12 departures · 1 completed · 6 still need passport info · 2 leave in the next 3 days and are not complete" */
export function ticketStatusLine(c: TicketCounts): string {
  const leaves = c.leavingSoon === 1 ? "leaves" : "leave";
  const is = c.leavingSoon === 1 ? "is" : "are";
  return `${c.total} ${c.total === 1 ? "departure" : "departures"} · ${c.done} completed · ${c.noPassport} still need passport info · ${c.leavingSoon} ${leaves} in the next 3 days and ${is} not complete`;
}

export interface ListEmpty {
  title: string;
  hint: string;
}

/** Empty-state copy. "Everything is done" only when the default view has nothing and no filter is on. */
export function ticketEmpty(f: TicketFilters): ListEmpty {
  const clean = f.show === "todo" && !f.query.trim() && f.operator === ALL_OPTION;
  return clean
    ? { title: "Everything is done", hint: "Every departure in the list is completed." }
    : { title: "No trips match", hint: "Try another search or tour operator." };
}
