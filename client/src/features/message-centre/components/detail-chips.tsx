import { DETAIL_KEYS, DETAIL_LABELS } from "@shared/messages/details";
import type { MessageDetailKey } from "../types";
import { DETAIL_CHIP, FIELD_TITLE } from "./classes";

interface DetailChipsProps {
  /** Called with the detail key when a chip is pressed. The caller inserts it at the cursor (insertDetail). */
  onPick: (key: MessageDetailKey) => void;
  /** Which chips to show, in order. Defaults to every detail. */
  keys?: readonly MessageDetailKey[];
  /** Small heading above the chips, for example "Add a detail from the booking". */
  heading?: string;
  disabled?: boolean;
}

/**
 * Row of dashed "+ First name" chips. The chip keeps focus on the text box (mouse down is cancelled), so the
 * caller can read selectionStart from its own textarea ref when onPick fires.
 */
export function DetailChips({ onPick, keys = DETAIL_KEYS, heading, disabled }: DetailChipsProps) {
  return (
    <div>
      {heading ? <div className={FIELD_TITLE}>{heading}</div> : null}
      <div className="flex flex-wrap gap-1.5">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(key)}
            className={DETAIL_CHIP}
          >
            + {DETAIL_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  );
}
