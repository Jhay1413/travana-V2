import { cn } from "@/lib/utils";
import type { StatusMessage } from "../state/trip-reducer";

/**
 * The green (or red, for a failure) message line under the toolbar. The live region stays mounted (empty, and out of the
 * layout, when there is no message) so a screen reader announces each message as it appears.
 */
export function StatusStrip({ message }: { message: StatusMessage | null }) {
  return (
    <div role="status" className={message ? undefined : "sr-only"}>
      {message && (
        <div
          className={cn(
            "rounded-xl border px-3.5 py-2.5 font-semibold",
            message.tone === "success" ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
          )}
          data-testid="text-trip-status"
        >
          {message.text}
        </div>
      )}
    </div>
  );
}
