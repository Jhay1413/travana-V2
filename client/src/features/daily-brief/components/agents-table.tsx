import { Fragment, useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { agentBriefPath } from "@/lib/agent-brief-links";
import { bestPerColumn, nextSort, sortAgents, type BestColumn } from "../lib/agents-table";
import type { AgentSortKey, BriefDay, BriefAgentRow, BriefAgents, BriefLateItem, SortDirection } from "../types";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase() || "?";
}

function OpenOverdue({ open, overdue, testId }: { open: number; overdue: number; testId: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={testId}>
      <span className="text-[13px] text-[#1F2937]">{open} open</span>
      {overdue > 0 && <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">{overdue} overdue</span>}
    </div>
  );
}

function LateItems({ items }: { items: BriefLateItem[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((i) => (
        <li key={`${i.kind}-${i.id}`} className="flex flex-wrap items-center gap-2 text-[13px] text-[#1F2937]">
          <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">{i.kind}</span>
          <span className="min-w-0 flex-1 truncate">{i.title}</span>
          <span className="text-[12px] font-semibold text-[#B91C1C]">{i.daysLate} {i.daysLate === 1 ? "day" : "days"} late</span>
        </li>
      ))}
    </ul>
  );
}

const COLUMNS: Array<{ key: AgentSortKey; label: string; align?: "center" }> = [
  { key: "enquiries", label: "New enquiries", align: "center" },
  { key: "quotes", label: "Quotes", align: "center" },
  { key: "bookings", label: "Bookings", align: "center" },
  { key: "lost", label: "Lost", align: "center" },
  { key: "tasks", label: "Tasks" },
  { key: "tickets", label: "Tickets" },
];

function Figure({ value, best, lost, testId }: { value: number; best?: boolean; lost?: boolean; testId: string }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-[28px] justify-center rounded-full px-2 py-0.5 text-[13px] font-semibold",
        best ? "bg-[#D1FAE5] text-[#047857]" : lost && value > 0 ? "text-[#DC2626]" : "text-[#1F2937]",
      )}
      data-testid={testId}
    >
      {value}
    </span>
  );
}

export function AgentsTable({ agents, day }: { agents: BriefAgents; day: BriefDay }) {
  const [sort, setSort] = useState<{ key: AgentSortKey; direction: SortDirection }>({ key: "bookings", direction: "desc" });
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => sortAgents(agents.rows, sort.key, sort.direction), [agents.rows, sort]);
  const best: Record<BestColumn, Set<string>> = useMemo(
    () => ({
      enquiries: bestPerColumn(agents.rows, "enquiries"),
      quotes: bestPerColumn(agents.rows, "quotes"),
      bookings: bestPerColumn(agents.rows, "bookings"),
    }),
    [agents.rows],
  );
  const arrow = (key: AgentSortKey) => (sort.key === key ? (sort.direction === "asc" ? " ▲" : " ▼") : "");
  const t = agents.totals;

  return (
    <section className="rounded-[20px] border border-[#E3E8EF] bg-white p-4 xl:p-5" data-testid="brief-agents">
      <h2 className="mb-3 text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">All agents</h2>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-[#4B5563]" data-testid="brief-agents-empty">No agents in this view.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E3E8EF] text-[12px] font-semibold text-[#4B5563]">
                <th className="py-2 pr-2">
                  <button type="button" onClick={() => setSort(nextSort(sort, "name"))} className="font-semibold hover:text-[#1F2937]" data-testid="brief-sort-name">
                    Agent{arrow("name")}
                  </button>
                </th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className={cn("px-2 py-2", c.align === "center" && "text-center")}>
                    <button type="button" onClick={() => setSort(nextSort(sort, c.key))} className="font-semibold hover:text-[#1F2937]" data-testid={`brief-sort-${c.key}`}>
                      {c.label}
                      {arrow(c.key)}
                    </button>
                  </th>
                ))}
                <th className="w-8" aria-label="Details" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r: BriefAgentRow) => {
                const expandable = r.lateItems.length > 0;
                const isOpen = open === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className="border-b border-[#F1F4F8]" data-testid={`brief-agent-${r.id}`}>
                      <td className="py-2.5 pr-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7] text-[12px] font-semibold text-[#92400E]" aria-hidden="true">
                            {initials(r.name)}
                          </span>
                          <div className="min-w-0">
                            <Link href={agentBriefPath(r.id, day)} className="block truncate text-[13px] font-semibold text-[#1F2937] hover:underline" data-testid={`brief-agent-link-${r.id}`}>
                              {r.name}
                            </Link>
                            <div className="truncate text-[12px] text-[#4B5563]">{r.base}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 text-center"><Figure value={r.enquiries} best={best.enquiries.has(r.id)} testId={`brief-agent-${r.id}-enquiries`} /></td>
                      <td className="px-2 text-center"><Figure value={r.quotes} best={best.quotes.has(r.id)} testId={`brief-agent-${r.id}-quotes`} /></td>
                      <td className="px-2 text-center"><Figure value={r.bookings} best={best.bookings.has(r.id)} testId={`brief-agent-${r.id}-bookings`} /></td>
                      <td className="px-2 text-center"><Figure value={r.lost} lost testId={`brief-agent-${r.id}-lost`} /></td>
                      <td className="px-2"><OpenOverdue open={r.tasks.open} overdue={r.tasks.overdue} testId={`brief-agent-${r.id}-tasks`} /></td>
                      <td className="px-2"><OpenOverdue open={r.tickets.open} overdue={r.tickets.overdue} testId={`brief-agent-${r.id}-tickets`} /></td>
                      <td className="pl-1 text-right">
                        {expandable && (
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? null : r.id)}
                            aria-expanded={isOpen}
                            aria-label={`Show ${r.name}'s overdue items`}
                            className="rounded-md p-1 text-[#4B5563] hover:bg-[#F5F7FA]"
                            data-testid={`brief-agent-expand-${r.id}`}
                          >
                            <ChevronDown className={cn("h-4 w-4 transition", isOpen && "rotate-180")} />
                          </button>
                        )}
                      </td>
                    </tr>
                    {isOpen && expandable && (
                      <tr>
                        <td colSpan={8} className="pb-3 pt-1">
                          <div className="rounded-[12px] bg-[#FEF2F2] p-3" data-testid={`brief-agent-late-${r.id}`}>
                            <LateItems items={r.lateItems} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="text-[13px] font-semibold text-[#1F2937]" data-testid="brief-agents-total">
                <td className="pt-3">Team total</td>
                <td className="px-2 pt-3 text-center">{t.enquiries}</td>
                <td className="px-2 pt-3 text-center">{t.quotes}</td>
                <td className="px-2 pt-3 text-center">{t.bookings}</td>
                <td className="px-2 pt-3 text-center">{t.lost}</td>
                <td className="px-2 pt-3">{t.tasks.open}{t.tasks.overdue > 0 && ` (${t.tasks.overdue} late)`}</td>
                <td className="px-2 pt-3">{t.tickets.open}{t.tickets.overdue > 0 && ` (${t.tickets.overdue} late)`}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
