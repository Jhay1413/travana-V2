import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { agentBriefPath } from "@/lib/agent-brief-links";
import { cn } from "@/lib/utils";
import { useTeamActivity, useTeamSales } from "../api/use-money-first";
import {
  ACTIVITY_COLUMNS,
  ACTIVITY_PERIODS,
  DEFAULT_ACTIVITY_SORT,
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
  type ActivityKey,
  type ActivityNote,
} from "../lib/activity-model";
import { memberTag } from "../lib/team-sales-model";
import type { ActivityPeriod } from "../types";
import { CardNote } from "./shared/bits";
import { MemberName, PressSwitch, SECTION_CARD, SectionHead, TD, TH } from "./shared/controls";

const NOTE_TONE: Record<ActivityNote["tone"], string> = {
  green: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  blue: "bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
};

const NOTE_COLS = { 1: "", 2: "min-[721px]:grid-cols-2", 3: "min-[721px]:grid-cols-3" } as const;

export function TeamActivityCard({ branchId }: { branchId?: string }) {
  const [period, setPeriod] = useState<ActivityPeriod>("week");
  const [sortKey, setSortKey] = useState<ActivityKey>(DEFAULT_ACTIVITY_SORT);
  const q = useTeamActivity(period, branchId);
  // Shop labels come from team sales (activity rows carry no branches).
  const sales = useTeamSales(branchId);
  const tags = new Map((sales.data?.rows ?? []).map((r) => [r.id, memberTag(r)]));

  const raw = q.data?.rows ?? null;
  const rows = raw ? sortActivityRows(raw, sortKey) : null;
  const totals = q.data?.totals ?? null;
  const notes = rows ? buildActivityNotes(rows, period) : [];

  return (
    <section aria-labelledby="activity-title" className={`${SECTION_CARD} flex flex-col gap-3.5`} data-testid="card-team-activity">
      <SectionHead
        id="activity-title"
        title="Team activity"
        sub={activitySubtitle(period, sortKey)}
        right={<PressSwitch label="Period" value={period} items={ACTIVITY_PERIODS} onChange={setPeriod} testId="switch-activity-period" />}
      />
      {q.isError && !q.data ? (
        <CardNote tone="error" testId="team-activity-error">
          Couldn't load team activity.
        </CardNote>
      ) : !rows || !totals ? (
        <div className="space-y-2" data-testid="team-activity-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <CardNote testId="team-activity-empty">No team activity to show.</CardNote>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <caption className="sr-only">Team activity for {period === "today" ? "today" : period === "week" ? "this week" : "this month"}</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${TH} text-left`}>Agent</th>
                  {ACTIVITY_COLUMNS.map((c) => {
                    const on = c.key === sortKey;
                    return (
                      <th key={c.key} scope="col" aria-sort={ariaSortFor(on)} className="px-2.5 py-1 text-right text-[12px]">
                        <button
                          type="button"
                          onClick={() => setSortKey(c.key)}
                          data-testid={`sort-activity-${c.key}`}
                          className={cn("py-1.5", on ? "font-semibold text-foreground" : "font-medium text-social-muted")}
                        >
                          {c.label} {on ? "↓" : ""}
                        </button>
                      </th>
                    );
                  })}
                  <th scope="col" className="px-2.5 py-1 text-right text-[12px] font-medium text-social-muted" data-testid="head-activity-response">
                    {RESPONSE_TIME_HEADER}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`row-team-activity-${r.id}`}>
                    <td className={TD}>
                      <MemberName name={r.name} tag={r.isHomeworker ? { kind: "home", label: "Homeworker" } : (tags.get(r.id) ?? null)} href={agentBriefPath(r.id)} />
                    </td>
                    {ACTIVITY_COLUMNS.map((c) => {
                      const value = r[c.key];
                      const best = isBestCell(rows, c.key, value);
                      return (
                        <td key={c.key} className={TD}>
                          <div className="flex flex-col items-end gap-[5px]">
                            <span className={cn("text-[14px] font-semibold xl:text-[15px]", best ? "text-status-scheduled-fg" : "text-foreground")}>
                              {activityValueText(c.key, value)}
                            </span>
                            <span aria-hidden className="block h-1.5 w-[110px] overflow-hidden rounded-full bg-status-draft-bg">
                              <span
                                className={cn("block h-full rounded-full", best ? "bg-emerald-500" : "bg-slate-400")}
                                style={{ width: `${barWidthPct(value, columnMax(rows, c.key))}%` }}
                              />
                            </span>
                          </div>
                        </td>
                      );
                    })}
                    <td className={`${TD} text-right text-[13px] text-social-muted`} data-testid={`cell-activity-response-${r.id}`}>
                      {RESPONSE_TIME_CELL}
                    </td>
                  </tr>
                ))}
                <tr className="bg-muted" data-testid="row-team-activity-total">
                  <th scope="row" className="border-t-2 border-social-border px-2.5 py-3 text-left font-semibold">Team</th>
                  {[totals.enquiries, totals.quotesSent, totals.followUpsDone, totals.bookings].map((v, i) => (
                    <td key={ACTIVITY_COLUMNS[i].key} className="border-t-2 border-social-border px-2.5 py-3 text-right font-semibold">{v}</td>
                  ))}
                  <td className="border-t-2 border-social-border px-2.5 py-3 text-right font-semibold">{activityValueText("conversion", totals.conversion)}</td>
                  <td className="border-t-2 border-social-border px-2.5 py-3" />
                </tr>
              </tbody>
            </table>
          </div>
          <div className={cn("grid grid-cols-1 gap-3", NOTE_COLS[notesColumns(notes.length + 1)])} data-testid="grid-activity-notes">
              {notes.map((n) => (
                <div key={n.key} className={cn("flex flex-col gap-1 rounded-xl px-4 py-3.5", NOTE_TONE[n.tone])} data-testid={`note-activity-${n.key}`}>
                  <b className="block font-semibold">{n.title}</b>
                  <span className="text-[13px]">{n.text}</span>
                </div>
              ))}
              {/* Where the design had "Slowest to reply": a single muted line until reply times are recorded. */}
              <div className="flex items-center rounded-xl bg-muted px-4 py-3.5 text-[13px] text-social-muted" data-testid="note-activity-reply-times">
                {REPLY_TIMES_NOTE}
              </div>
            </div>
          <p className="text-[12px] text-social-muted">
            Click a column to sort. Bars compare the team within each column, and green marks the best figure. Conversion is bookings divided by quotes sent. Bookings here count only deals owned by the people listed.
          </p>
        </>
      )}
    </section>
  );
}
