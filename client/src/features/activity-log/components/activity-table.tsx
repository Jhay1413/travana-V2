import type { ActivityLogItem } from "@shared/activity-log/activity-log.contract";
import { detailsText, formatWhen, whatText, whoText } from "../lib/activity-log-format";
import { CARD } from "./styles";

interface ActivityTableProps {
  items: ActivityLogItem[];
  /** Super Admin view: adds the Agency column. */
  showAgency: boolean;
}

const TH = "px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]";
const TD = "px-3.5 py-3 align-top text-[13px] text-[#111827]";

/** The log as a table: When (UK time), Who, Action, What, Details. */
export function ActivityTable({ items, showAgency }: ActivityTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse" aria-label="Audit log" data-testid="table-activity">
        <thead>
          <tr className="border-b border-[#EEF1F5] bg-[#F8FAFC]">
            <th className={TH}>When (UK time)</th>
            <th className={TH}>Who</th>
            {showAgency && <th className={TH}>Agency</th>}
            <th className={TH}>Action</th>
            <th className={TH}>What</th>
            <th className={TH}>Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-b border-[#EEF1F5] last:border-0" data-testid={`row-activity-${item.action}`} data-action={item.action}>
              <td className={`${TD} whitespace-nowrap text-[#4B5563]`}>{formatWhen(item.createdAt)}</td>
              <td className={TD}>{whoText(item)}</td>
              {showAgency && <td className={TD}>{item.orgName ?? <span className="text-[#6B7280]">No agency</span>}</td>}
              <td className={TD}>
                <span className="inline-block whitespace-nowrap rounded-full bg-[#F1F5F9] px-[9px] py-[3px] text-[11px] font-semibold text-[#334155]">{item.label}</span>
              </td>
              <td className={TD}>{whatText(item)}</td>
              <td className={`${TD} text-[#4B5563]`}>{detailsText(item) || <span className="text-[#9CA3AF]">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ActivityLoading() {
  return (
    <div role="status" className={`${CARD} p-6 text-center text-[#4B5563]`} data-testid="state-activity-loading">
      Loading the audit log…
    </div>
  );
}

export function ActivityEmpty() {
  return (
    <p className={`${CARD} m-0 p-6 text-center text-[#4B5563]`} data-testid="state-activity-empty">
      Nothing has been logged for these filters yet.
    </p>
  );
}

export function ActivityError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[#B91C1C]" data-testid="state-activity-error">
      <span className="font-semibold">{message}</span>
      <button type="button" onClick={onRetry} className="min-h-9 cursor-pointer rounded-[10px] border border-[#FECACA] bg-white px-3 font-semibold text-[#B91C1C]">
        Try again
      </button>
    </div>
  );
}
