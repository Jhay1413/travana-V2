import { plural } from "@/lib/money";
import type { ForwardAgentRow } from "../types";

export interface AgentBarRow {
  key: string;
  name: string;
  value: number;
  /** Bar width, whole percent of the top agent. */
  barPct: number;
  sub: string;
}

/** All agents, biggest first, with the "Unassigned" row (no agent id) last. */
export function buildAgentRows(rows: ForwardAgentRow[]): AgentBarRow[] {
  const total = rows.reduce((s, r) => s + Math.max(0, r.commission), 0);
  const top = rows.reduce((m, r) => Math.max(m, r.commission), 0);
  const ordered = [...rows.filter((r) => r.id !== null), ...rows.filter((r) => r.id === null)];
  return ordered.map((r) => ({
    key: r.id ?? "unassigned",
    name: r.name,
    value: r.commission,
    barPct: top > 0 ? Math.min(100, Math.max(0, Math.round((r.commission / top) * 100))) : 0,
    sub: `${plural(r.bookings, "booking")} · ${total > 0 ? Math.round((Math.max(0, r.commission) / total) * 100) : 0}% of the forwards`,
  }));
}
