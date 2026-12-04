import { useState } from "react";
import { useLocation } from "wouter";
import { Users } from "lucide-react";
import { useSetPrimaryQuote } from "@/hooks/mutations";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import type { Transaction } from "@/features/quote/types";

/** The "+N" pill next to a title; opens the list of quote variants with "Set as main". */
export function DealCardQuotes({ transaction: t, count }: { transaction: Transaction; count: number }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const setPrimaryQuote = useSetPrimaryQuote();
  const [open, setOpen] = useState(false);
  const variants = t.quote_variants || [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-[3px] rounded-full bg-stage-quoted-bg px-[7px] py-px align-middle text-[11px] font-semibold text-stage-quoted-fg"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          title={`${count} duplicate quote${count > 1 ? "s" : ""}`}
          data-testid={`button-duplicate-quotes-${t.id}`}
        >
          <Users className="h-[11px] w-[11px]" strokeWidth={2.2} />+{count}
        </button>
      </PopoverTrigger>
      {/* Portalled to the body so the column's overflow / stacking context can't clip or cover it; it flips/shifts at the viewport edge. */}
      <PopoverContent
        align="start"
        sideOffset={4}
        collisionPadding={8}
        avoidCollisions
        hideWhenDetached
        className="z-[200] w-max min-w-60 max-w-[min(24rem,calc(100vw-16px))] rounded-xl border-social-border p-1 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        data-testid={`popover-duplicate-quotes-${t.id}`}
      >
          {variants.map((q) => {
            const isPrimary = q.isQuoteCopy === false;
            return (
              <div key={q.id} className="group/qv flex w-full items-center gap-1 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    if (t.client_id) setLocation(`/clients/${t.client_id}?holiday=quote:${q.id}`);
                  }}
                >
                  <span className="line-clamp-2 break-words text-xs text-foreground/80" title={q.title || "Untitled quote"}>{q.title || "Untitled quote"}</span>
                  {isPrimary && (
                    <span className="ml-auto shrink-0 rounded-full bg-stage-quoted-bg px-1.5 py-0.5 text-[9px] font-semibold text-stage-quoted-fg">Primary</span>
                  )}
                </button>
                {!isPrimary && (
                  <button
                    type="button"
                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground transition-colors hover:text-social-orange-text sr-only group-hover/qv:not-sr-only group-focus-within/qv:not-sr-only focus:not-sr-only"
                    title="Set as main"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      setPrimaryQuote.mutate(q.id, {
                        onSuccess: () => toast({ title: "Primary quote updated" }),
                        onError: () => toast({ title: "Failed to set primary", variant: "destructive" }),
                      });
                    }}
                  >
                    Set as main
                  </button>
                )}
              </div>
            );
          })}
      </PopoverContent>
    </Popover>
  );
}
