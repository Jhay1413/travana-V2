import { channelCopy, CHANNEL_SUB } from "../../lib/channel-copy";
import { cardMeta, cardPill, type TypeSummary } from "../../lib/channel-view";
import { ChannelTile } from "../channel-tile";
import { Pill } from "../pill";
import { BTN_NAVY_SMALL, BTN_OUTLINE_SMALL } from "../page-classes";

interface ChannelCardProps {
  summary: TypeSummary;
  selected: boolean;
  pendingType: string | null;
  onOpen: (type: string) => void;
}

/** One channel type: what it is, how it is doing, and the button that opens its panel. */
export function ChannelCard({ summary, selected, pendingType, onOpen }: ChannelCardProps) {
  const { type, label } = summary;
  // "Connect" only while the agency can still connect this type and has no account of it; otherwise "Manage".
  const off = summary.accounts.length === 0 && summary.connectable;
  const meta = cardMeta(summary);
  return (
    <div
      className={`flex flex-col gap-3 rounded-[18px] bg-white p-[18px] ${selected ? "border-2 border-[#F59E0B] shadow-[0_8px_24px_rgba(245,158,11,.15)]" : "border border-[#E3E8EF]"}`}
      data-testid={`card-channel-${type}`}
      data-selected={selected ? "true" : "false"}
    >
      <div className="flex items-start gap-3">
        <ChannelTile type={type} size={44} />
        <div className="min-w-0 flex-1">
          <b className="text-[15px] font-semibold">{label}</b>
          <div className="text-[12px] text-[#4B5563]">{CHANNEL_SUB}</div>
        </div>
        <Pill kind={cardPill(summary, pendingType)} testId={`pill-channel-${type}`} />
      </div>
      <p className="m-0 flex-1 text-[13px] leading-[1.5] text-[#374151]">{channelCopy(type).description}</p>
      <div className="flex items-center justify-between gap-2.5">
        <span className="text-[12px] text-[#4B5563]" data-testid={`meta-channel-${type}`}>
          {meta}
        </span>
        <button
          type="button"
          className={off ? BTN_NAVY_SMALL : BTN_OUTLINE_SMALL}
          aria-label={`${off ? "Connect" : "Manage"} ${label}`}
          onClick={() => onOpen(type)}
          data-testid={`button-open-${type}`}
        >
          {off ? "Connect" : "Manage"}
        </button>
      </div>
    </div>
  );
}
