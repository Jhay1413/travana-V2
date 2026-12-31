import { Spinner } from "@/components/ui/spinner";
import { CARD_BUTTON, FOCUS } from "@/components/shared/post-board/classes";
import { cn } from "@/lib/utils";

/** The orange main next step of a social card: generate, edit or post again. */
export function PrimaryCardButton({ label, busy = false, onClick, testId }: { label: string; busy?: boolean; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={onClick}
      className={cn(CARD_BUTTON, FOCUS, "cursor-pointer border-0 bg-[#F59E0B] text-[#1F2D44] disabled:cursor-not-allowed disabled:opacity-60")}
      data-testid={testId}
    >
      {busy && <Spinner className="h-3 w-3" />}
      {label}
    </button>
  );
}
