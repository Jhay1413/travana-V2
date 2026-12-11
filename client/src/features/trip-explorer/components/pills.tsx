import type { TripKind, TripStatusKey } from "@shared/trip-explorer/trip-explorer.contract";
import { cn } from "@/lib/utils";
import { KIND_META, statusColours, statusLabel } from "../lib/trip-status";

const PILL = "inline-block whitespace-nowrap rounded-full px-[9px] py-[3px] text-[11px] font-semibold";

export function KindPill({ kind, className }: { kind: TripKind; className?: string }) {
  const meta = KIND_META[kind];
  return (
    <span className={cn(PILL, className)} style={{ background: meta.pillBg, color: meta.pillText }}>
      {meta.label}
    </span>
  );
}

export function StatusPill({ status, className }: { status: TripStatusKey; className?: string }) {
  const [bg, fg] = statusColours(status);
  return (
    <span className={cn(PILL, className)} style={{ background: bg, color: fg }}>
      {statusLabel(status)}
    </span>
  );
}
