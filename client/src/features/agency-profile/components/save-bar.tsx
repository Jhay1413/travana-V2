import { FOCUS } from "./classes";

interface SaveBarProps {
  dirty: boolean;
  saving: boolean;
  /** An image is still uploading, so neither button can act on the whole form yet. */
  uploading: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

export function SaveBar({ dirty, saving, uploading, onSave, onDiscard }: SaveBarProps) {
  const busy = saving || uploading;
  return (
    <div
      className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2.5 rounded-2xl bg-[#1F2D44] px-4 py-3 text-white shadow-[0_10px_30px_rgba(15,27,46,.25)]"
      data-testid="profile-save-bar"
    >
      <span className="flex-1 text-[13px]">{dirty ? "You have unsaved changes." : "All changes saved."}</span>
      <button
        type="button"
        onClick={onDiscard}
        disabled={busy}
        className={`min-h-11 cursor-pointer rounded-xl border border-white/30 bg-transparent px-3.5 font-semibold text-white disabled:cursor-default ${FOCUS}`}
        data-testid="button-discard-profile"
      >
        Discard
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={busy}
        className={`min-h-11 cursor-pointer rounded-xl border-0 bg-[#F59E0B] px-[18px] font-bold text-[#1F2D44] disabled:cursor-default ${FOCUS}`}
        data-testid="button-save-profile"
      >
        Save changes
      </button>
    </div>
  );
}
