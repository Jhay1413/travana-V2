import { channelCopy, CHANNEL_SUB } from "../../lib/channel-copy";
import { cardPill, type TypeSummary } from "../../lib/channel-view";
import { ChannelTile } from "../channel-tile";
import { Pill } from "../pill";

/** Icon, name, sub-label, status pill and the description of the selected channel. */
export function DetailHead({ summary, pendingType }: { summary: TypeSummary; pendingType: string | null }) {
  return (
    <>
      <div className="flex items-center gap-3.5">
        <ChannelTile type={summary.type} size={52} />
        <div className="min-w-0 flex-1">
          <h2 id="ig-det" className="m-0 text-[18px] font-semibold">
            {summary.label}
          </h2>
          <div className="text-[13px] text-[#4B5563]">{CHANNEL_SUB}</div>
        </div>
        <Pill kind={cardPill(summary, pendingType)} testId="pill-detail-status" />
      </div>
      <p className="m-0 text-[13px] leading-[1.6] text-[#374151]">{channelCopy(summary.type).description}</p>
    </>
  );
}
