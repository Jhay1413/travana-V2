import { channelCopy, channelInitials } from "../lib/channel-copy";

/** Coloured initials tile for a channel (design: radius = size / 3.5, font = size / 3). */
export function ChannelTile({ type, size }: { type: string; size: 36 | 44 | 52 }) {
  return (
    <span
      aria-hidden="true"
      className="grid flex-none place-items-center font-bold text-white"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size / 3.5),
        fontSize: Math.round(size / 3),
        background: channelCopy(type).colour,
      }}
    >
      {channelInitials(type)}
    </span>
  );
}
