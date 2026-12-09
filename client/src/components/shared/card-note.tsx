import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Muted message inside a card (empty and error states). */
export function CardNote({ children, testId, tone = "muted" }: { children: ReactNode; testId?: string; tone?: "muted" | "error" }) {
  return (
    <div
      className={cn("py-6 text-center text-[13px]", tone === "error" ? "text-status-failed-fg" : "text-social-muted")}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
