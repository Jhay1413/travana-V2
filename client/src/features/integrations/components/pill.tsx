import { PILLS, type PillKey } from "../lib/channel-view";

/** Status pill (Connected / Not connected / Not working / Check / Connecting). */
export function Pill({ kind, testId }: { kind: PillKey; testId?: string }) {
  const p = PILLS[kind];
  return (
    <span
      className="whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold"
      style={{ background: p.bg, color: p.fg }}
      data-testid={testId}
      data-pill={kind}
    >
      {p.label}
    </span>
  );
}
