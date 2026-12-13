import type { AttentionRow } from "../../lib/attention-rows";
import { BTN_NAVY } from "../page-classes";

/** The first broken account of the channel: what is wrong, and the button that starts the fix. */
export function ProblemBox({ row, canWrite, busy, onFix }: { row: AttentionRow; canWrite: boolean; busy: boolean; onFix: (row: AttentionRow) => void }) {
  const lost = row.fixLabel === "Reconnect";
  return (
    <div className="flex flex-col gap-2.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-4 py-3.5" data-testid="detail-problem">
      <b className="font-semibold text-[#B91C1C]">{row.problem}</b>
      <div className="text-[13px] text-[#374151]">
        {lost
          ? `${row.accountName} can't send or receive messages until it is connected again.`
          : `${row.accountName} was added but not finished, so messages can't come through yet.`}
      </div>
      {canWrite && row.connectable && (
        <div>
          <button type="button" className={BTN_NAVY} disabled={busy} onClick={() => onFix(row)} data-testid={`button-fix-${row.type}`}>
            {row.fixLabel}
          </button>
        </div>
      )}
    </div>
  );
}
