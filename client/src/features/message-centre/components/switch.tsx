import { useId } from "react";
import { cn } from "@/lib/utils";
import { SR_ONLY, SWITCH_KNOB, SWITCH_TRACK } from "./classes";

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name, for example "Turn Welcome home on". */
  label: string;
  /** Cannot be flipped. The button stays focusable so the reason can be read. */
  disabled?: boolean;
  /** Why it is disabled; shown as a tooltip and read out to screen readers. */
  disabledReason?: string;
}

/** On/off switch: amber when on, grey when off, dimmed with a reason when locked. */
export function Switch({ checked, onChange, label, disabled, disabledReason }: SwitchProps) {
  const reasonId = useId();
  const locked = disabled === true;
  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-disabled={locked || undefined}
        aria-describedby={locked && disabledReason ? reasonId : undefined}
        title={locked ? disabledReason : undefined}
        onClick={() => {
          if (!locked) onChange(!checked);
        }}
        className={cn(
          SWITCH_TRACK,
          checked ? "justify-end bg-[#F59E0B]" : "justify-start bg-[#CBD5E1]",
          locked ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        )}
      >
        <span className={SWITCH_KNOB} />
      </button>
      {locked && disabledReason ? (
        <span id={reasonId} className={SR_ONLY}>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}
