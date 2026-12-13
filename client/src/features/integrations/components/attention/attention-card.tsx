import type { AttentionRow } from "../../lib/attention-rows";
import { ChannelTile } from "../channel-tile";
import { BTN_NAVY_SMALL } from "../page-classes";

interface AttentionCardProps {
  rows: AttentionRow[];
  canWrite: boolean;
  busy: boolean;
  onFix: (row: AttentionRow) => void;
}

/** "Needs attention": one row per broken account. Renders nothing when everything works. */
export function AttentionCard({ rows, canWrite, busy, onFix }: AttentionCardProps) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="ig-issues" className="rounded-[20px] border border-[#FECACA] bg-white px-[22px] py-[18px]" data-testid="integrations-attention">
      <h2 id="ig-issues" className="m-0 mb-1 text-[16px] font-semibold text-[#B91C1C]">
        Needs attention
      </h2>
      {rows.map((row) => (
        <div key={row.channelId} className="flex flex-wrap items-center gap-3 border-t border-[#F1F4F8] py-2.5" data-testid={`row-attention-${row.channelId}`}>
          <ChannelTile type={row.type} size={36} />
          <div className="min-w-0 flex-[1_1_300px]">
            <b className="font-semibold">{row.channelLabel}</b>
            <span className="text-[#4B5563]"> · {row.accountName}</span>
            <div className="text-[13px] text-[#4B5563]">{row.problem}</div>
          </div>
          {!row.connectable ? (
            <span className="text-[13px] text-[#4B5563]" data-testid={`text-attention-unavailable-${row.channelId}`}>
              This channel can't be connected here any more.
            </span>
          ) : canWrite ? (
            <button type="button" className={BTN_NAVY_SMALL} disabled={busy} onClick={() => onFix(row)} data-testid={`button-attention-fix-${row.channelId}`}>
              {row.fixLabel}
            </button>
          ) : (
            <span className="text-[13px] text-[#4B5563]">Ask an admin to reconnect.</span>
          )}
        </div>
      ))}
    </section>
  );
}
