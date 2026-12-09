import { Link } from "wouter";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ForwardsOverview } from "../types";
import { buildSteps } from "../lib/steps";
import { OverviewGate } from "./overview-gate";

const BADGE: Record<string, string> = {
  balances: "bg-[#DBEAFE] text-[#1D4ED8]",
  targets: "bg-[#FEF3C7] text-[#B45309]",
  checkpoint: "bg-[#D1FAE5] text-[#047857]",
};

export function ForwardsSteps({ data, isError, error }: { data: ForwardsOverview | undefined; isError: boolean; error: unknown }) {
  return (
    <section
      aria-label="How forwards work"
      className="grid grid-cols-1 overflow-hidden rounded-[20px] border border-social-border bg-card md:grid-cols-3"
      data-testid="forwards-steps"
    >
      <OverviewGate
        data={data}
        isError={isError}
        error={error}
        testId="forwards-steps-body"
        skeleton={
          <div className="space-y-2 p-5">
            <Skeleton className="h-12 w-full" />
          </div>
        }
      >
        {(o) => (
          <>
            {buildSteps(o.months, o.balances).map((s, i) => (
              <div
                key={s.key}
                className={cn("flex items-start gap-3.5 px-5 py-[18px]", i > 0 && "border-t border-social-border md:border-l md:border-t-0")}
                data-testid={`step-${s.key}`}
              >
                <span className={cn("grid h-10 w-10 flex-none place-items-center rounded-xl font-bold", BADGE[s.key])}>{s.n}</span>
                <div>
                  <b className="font-semibold">{s.title}</b>
                  <div className="text-[13px] leading-[1.5] text-social-muted" data-testid={`step-${s.key}-text`}>
                    {s.text}
                    {s.link && (
                      <>
                        {" "}
                        <Link href={s.link.href} className="font-semibold text-social-orange-text hover:underline" data-testid="link-steps-set-targets">
                          {s.link.label}
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
      </OverviewGate>
    </section>
  );
}
