import { stageRows } from "../../lib/labels";
import { isOwing } from "../../lib/status";
import type { BalanceDetail, ReminderStage } from "../../types";
import { ChaseButton } from "../chase-button";

interface ReminderStagesProps {
  detail: BalanceDetail;
  sending: boolean;
  onSend: (stage: ReminderStage) => void;
}

/** 1st, 2nd and Final reminder with when each went, and the one button for the next stage. */
export function ReminderStages({ detail, sending, onSend }: ReminderStagesProps) {
  return (
    <div data-testid="drawer-reminders">
      <h3 className="m-0 mb-2 text-[15px] font-semibold">Reminders</h3>
      {stageRows(detail).map((s) => (
        <div key={s.stage} className="flex items-center gap-2.5 border-t border-[#F1F4F8] py-2" data-testid={`row-reminder-stage-${s.stage}`} data-state={s.state}>
          <span
            aria-hidden
            className="box-border h-3 w-3 flex-none rounded-full"
            style={s.state === "sent" ? { background: s.color } : { border: "2px solid #CBD5E1" }}
          />
          <span className="flex-1 text-[13px] font-semibold">{s.label}</span>
          <span className="text-[12px] text-[#4B5563]">{s.when}</span>
        </div>
      ))}
      {isOwing(detail.status) ? (
        <ChaseButton
          nextStage={detail.reminders.nextStage}
          pending={sending}
          onSend={onSend}
          testId="button-drawer-chase"
          className="mt-2 h-[42px]"
        />
      ) : null}
    </div>
  );
}
