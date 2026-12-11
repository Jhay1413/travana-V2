import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface StatusBannerProps {
  children: ReactNode;
  /** success (green, default) or error (red). */
  tone?: "success" | "error";
}

/** The strip under the tabs after something is saved or sent ("Draft saved."). Announced to screen readers. */
export function StatusBanner({ children, tone = "success" }: StatusBannerProps) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-[12px] border px-4 py-3 font-semibold",
        tone === "success" ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]",
      )}
    >
      {children}
    </div>
  );
}
