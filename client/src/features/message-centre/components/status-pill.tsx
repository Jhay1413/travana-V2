import { PILL } from "./classes";
import { PILL_INFO, type PillStatus } from "../lib/pill-status";

interface StatusPillProps {
  /** approved, pending (shown "Waiting for Meta"), rejected, draft, paused, disabled or changes_not_sent. */
  status: PillStatus;
}

/** Small coloured status label. The text is always shown, never colour alone. */
export function StatusPill({ status }: StatusPillProps) {
  const info = PILL_INFO[status];
  return (
    <span className={PILL} style={{ background: info.bg, color: info.fg }} data-testid={`status-pill-${status}`}>
      {info.label}
    </span>
  );
}
