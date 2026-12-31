import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { chooseDates, dueRangeError, editDates, monthOptions, NO_DATES, type DueDates } from "../lib/due-filter";
import { agentOptions } from "../lib/status";
import type { BalanceSummary } from "../types";
import { ERROR_LINE, FOCUS, INPUT } from "./classes";

const EVERY_AGENT = "every-agent";
const TRIGGER = `h-[36px] w-[180px] rounded-[10px] border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#374151] shadow-none ${FOCUS}`;
const ITEM = "text-[13px]";
const DATE_LABEL = "flex items-center gap-1.5 text-[12px] font-semibold";

export function AgentSelect({ agents, agentId, onAgent }: { agents: BalanceSummary["agents"]; agentId: string | null; onAgent: (agentId: string | null) => void }) {
  return (
    <Select value={agentId ?? EVERY_AGENT} onValueChange={(v) => onAgent(v === EVERY_AGENT ? null : v)}>
      <SelectTrigger className={TRIGGER} aria-label="Agent" data-testid="select-balances-agent">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EVERY_AGENT} className={ITEM}>
          Every agent
        </SelectItem>
        {agentOptions(agents).map((a) => (
          <SelectItem key={a.id} value={a.id} className={ITEM}>
            {a.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Month picker, custom From / To (either may be left open) and a clear button. */
export function DueDateFilter({ today, dates, onDates }: { today: string; dates: DueDates; onDates: (dates: DueDates) => void }) {
  const error = dueRangeError(dates);
  return (
    <>
      <Select value={dates.choice} onValueChange={(v) => onDates(chooseDates(dates, v))}>
        <SelectTrigger className={TRIGGER} aria-label="Balance due date" data-testid="select-balances-due">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-[320px]">
          <SelectItem value="any" className={ITEM}>
            Any date
          </SelectItem>
          <SelectItem value="custom" className={ITEM}>
            Custom dates
          </SelectItem>
          {monthOptions(today).map((m) => (
            <SelectItem key={m.value} value={m.value} className={ITEM}>
              {m.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {dates.choice === "custom" ? (
        <>
          <label className={DATE_LABEL}>
            From
            <input type="date" value={dates.from} onChange={(e) => onDates(editDates(dates, { from: e.target.value }))} className={`${INPUT} h-[36px] text-[12px]`} aria-invalid={error !== null} data-testid="input-balances-due-from" />
          </label>
          <label className={DATE_LABEL}>
            To
            <input type="date" value={dates.to} onChange={(e) => onDates(editDates(dates, { to: e.target.value }))} className={`${INPUT} h-[36px] text-[12px]`} aria-invalid={error !== null} data-testid="input-balances-due-to" />
          </label>
        </>
      ) : null}
      {dates.choice !== "any" ? (
        <button
          type="button"
          onClick={() => onDates(NO_DATES)}
          className={`min-h-[36px] cursor-pointer rounded-[8px] border-0 bg-transparent px-2 text-[12px] font-semibold text-[#4B5563] underline hover:text-[#1F2937] ${FOCUS}`}
          data-testid="button-balances-due-clear"
        >
          Clear dates
        </button>
      ) : null}
      {error ? (
        <span className={ERROR_LINE} role="alert" data-testid="text-balances-due-error">
          {error}
        </span>
      ) : null}
    </>
  );
}
