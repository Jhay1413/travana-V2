import { cn } from "@/lib/utils";
import { COUNT_LABELS, countTrend, scopedCountLine, weekdayName } from "../lib/brief-format";
import type { BriefCount, BriefCountKey, BriefDay } from "../types";

const BAR_COLOURS: Record<BriefCountKey, string> = {
  enquiries: "#3B82F6",
  quotes: "#F59E0B",
  bookings: "#10B981",
  lost: "#9CA3AF",
};

interface CountCardsProps {
  day: BriefDay;
  date: string;
  counts: BriefCount[];
  agencyView: boolean;
}

export function CountCards({ day, date, counts, agencyView }: CountCardsProps) {
  const weekday = weekdayName(date);
  return (
    <section data-testid="brief-counts">
      <h2 className="mb-2 text-[15px] font-semibold text-[#1F2937] xl:text-[16px]">{day === "today" ? "Today so far" : "Yesterday"}</h2>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {counts.map((c) => {
          const trend = agencyView ? countTrend(c, weekday, day) : null;
          return (
            <div
              key={c.key}
              className="relative overflow-hidden rounded-[18px] border border-[#E3E8EF] bg-white py-4 pl-6 pr-4"
              data-testid={`brief-count-${c.key}`}
            >
              <span className="absolute inset-y-4 left-0 w-1.5 rounded-r-full" style={{ backgroundColor: BAR_COLOURS[c.key] }} aria-hidden="true" />
              <div className="text-[12px] font-medium text-[#4B5563]">{COUNT_LABELS[c.key]}</div>
              <div className="mt-1 text-[28px] font-semibold leading-tight text-[#1F2937] xl:text-[32px]" data-testid={`brief-count-${c.key}-value`}>
                {c.value}
              </div>
              <div
                className={cn(
                  "mt-1 text-[12px]",
                  trend?.tone === "good" && "font-semibold text-[#059669]",
                  trend?.tone === "bad" && "font-semibold text-[#DC2626]",
                  (!trend || trend.tone === "flat") && "text-[#4B5563]",
                )}
                data-testid={`brief-count-${c.key}-sub`}
              >
                {agencyView ? (trend?.text ?? "") : scopedCountLine(c)}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
