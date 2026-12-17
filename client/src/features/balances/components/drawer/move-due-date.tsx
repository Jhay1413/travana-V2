import { useState } from "react";
import { requestErrorMessage } from "@/lib/request-error";
import { useMoveDueDate } from "../../api/use-balances";
import { addDays } from "../../lib/dates";
import { moveIntro, newDueHelp, newDueProblem, quickPicks, latestAllowedDue } from "../../lib/due-picks";
import { dueChangeLine, moveOutcomeView } from "../../lib/labels";
import type { BalanceDetail } from "../../types";
import { BTN_PURPLE, ERROR_LINE, FIELD_LABEL, INPUT, chipClass } from "../classes";
import type { NoticeModel } from "../notice";

interface MoveDueDateProps {
  detail: BalanceDetail;
  today: string;
  onNotice: (notice: NoticeModel) => void;
}

/** "Give them more time": quick dates, the date box, a reason, two ticks, and the history of earlier moves. */
export function MoveDueDate({ detail, today, onNotice }: MoveDueDateProps) {
  const move = useMoveDueDate();
  const [newDue, setNewDue] = useState("");
  const [reason, setReason] = useState("");
  const [restart, setRestart] = useState(true);
  const [tell, setTell] = useState(true);
  const [err, setErr] = useState("");

  const latest = detail.latestAllowedDue || latestAllowedDue(detail.travelDate);
  const picks = quickPicks(today, detail.dueDate, latest);

  const save = () => {
    const problem = newDueProblem({ newDue, dueDate: detail.dueDate, travelDate: detail.travelDate, today });
    if (problem) {
      setErr(problem);
      return;
    }
    setErr("");
    move.mutate(
      { bookingId: detail.bookingId, input: { dueDate: newDue, reason: reason.trim() || undefined, restartReminders: restart, tellClient: tell } },
      {
        onSuccess: (result) => {
          onNotice(
            moveOutcomeView({
              clientName: detail.clientName,
              stillToPayPence: detail.stillToPayPence,
              newDue,
              today,
              restarted: restart,
              hadReminders: detail.reminders.sent.length > 0,
              told: tell ? result.newDateMessage : null,
            }),
          );
          setNewDue("");
          setReason("");
        },
        onError: (e) => setErr(requestErrorMessage(e, "The due date couldn't be moved. Please try again.")),
      },
    );
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-[#E9D5FF] bg-[#FAF5FF] p-3.5" data-testid="drawer-move-due">
      <div>
        <h3 className="m-0 text-[15px] font-semibold">Give them more time</h3>
        <p className="m-0 mt-0.5 text-[12px] text-[#4B5563]" data-testid="text-move-intro">
          {moveIntro({ dueDate: detail.dueDate, travelDate: detail.travelDate, today })}
        </p>
      </div>
      <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-1.5">
        {picks.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={newDue === p.date}
            disabled={p.off}
            onClick={() => {
              setNewDue(p.date);
              setErr("");
            }}
            className={`${chipClass(newDue === p.date)}${p.off ? " cursor-default opacity-45" : ""}`}
            data-testid={`button-quick-${p.key}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label className={FIELD_LABEL}>
        New balance due date
        <input
          type="date"
          value={newDue}
          min={addDays(today, 1)}
          max={latest}
          onChange={(e) => {
            setNewDue(e.target.value);
            setErr("");
          }}
          className={INPUT}
          data-testid="input-new-due"
        />
        <span className="text-[11px] font-normal text-[#4B5563]" data-testid="text-new-due-help">
          {newDueHelp(newDue, detail.travelDate, today)}
        </span>
      </label>
      <label className={FIELD_LABEL}>
        Reason (for your records)
        <input
          type="text"
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Waiting for payday on the 28th"
          className={`${INPUT} font-normal`}
          data-testid="input-move-reason"
        />
      </label>
      <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
        <input type="checkbox" checked={restart} onChange={() => setRestart(!restart)} className="h-[18px] w-[18px] accent-[#6D28D9]" data-testid="checkbox-restart-reminders" />
        Start reminders again from the 1st
      </label>
      <label className="flex cursor-pointer items-center gap-2.5 text-[13px]">
        <input type="checkbox" checked={tell} onChange={() => setTell(!tell)} className="h-[18px] w-[18px] accent-[#6D28D9]" data-testid="checkbox-tell-client" />
        Let the client know the new date
      </label>
      <button type="button" onClick={save} disabled={move.isPending} className={BTN_PURPLE} data-testid="button-move-save">
        {move.isPending ? "Saving..." : "Move the due date"}
      </button>
      <span role="status" className={ERROR_LINE} data-testid="text-move-error">
        {err}
      </span>
      {detail.dueChanges.length > 0 ? (
        <div className="border-t border-[#E9D5FF] pt-2" data-testid="drawer-date-changes">
          <div className="mb-1 text-[12px] font-semibold">Date changes</div>
          {detail.dueChanges.map((c) => (
            <div key={`${c.at}-${c.to}`} className="py-[3px] text-[12px] text-[#374151]">
              {dueChangeLine(c)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
