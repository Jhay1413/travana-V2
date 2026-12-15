import type { ReactNode } from "react";
import { gbp, plural } from "@/lib/money";
import { cn } from "@/lib/utils";
import { dayProfitLabel, dayProfitSub, monthName, profitTrend, targetPercentText, targetSub, weekdayName } from "../lib/brief-format";
import type { BriefDay, BriefKpis } from "../types";

interface KpiBoxProps {
  label: string;
  value: string;
  sub: ReactNode;
  highlight?: boolean;
  testId: string;
  children?: ReactNode;
}

function KpiBox({ label, value, sub, highlight, testId, children }: KpiBoxProps) {
  return (
    <div
      className={cn("rounded-[18px] border bg-[#1F2D44] px-5 py-4 text-white", highlight ? "border-[#FBBF24]" : "border-[#2D4262]")}
      data-testid={testId}
    >
      <div className="text-[12px] font-medium text-[#9CA3AF]">{label}</div>
      <div className={cn("mt-1 text-[24px] font-semibold leading-tight xl:text-[28px]", highlight ? "text-[#FBBF24]" : "text-white")} data-testid={`${testId}-value`}>
        {value}
      </div>
      {children}
      <div className="mt-1 text-[12px] text-[#9CA3AF]" data-testid={`${testId}-sub`}>
        {sub}
      </div>
    </div>
  );
}

interface KpiRowProps {
  day: BriefDay;
  date: string;
  kpis: BriefKpis;
}

export function KpiRow({ day, date, kpis }: KpiRowProps) {
  const weekday = weekdayName(date);
  const trend = kpis.dayVsLastWeek ? profitTrend(kpis.day.profit, kpis.dayVsLastWeek.profit, weekday) : null;
  const percent = kpis.target.percent;
  return (
    <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" data-testid="brief-kpis">
      <KpiBox
        testId="brief-kpi-day"
        label={dayProfitLabel(day)}
        value={gbp(kpis.day.profit)}
        highlight
        sub={
          <>
            {dayProfitSub(day, kpis.day.bookings)}
            {trend && (
              <span
                className={cn("ml-2 font-semibold", trend.tone === "good" && "text-[#34D399]", trend.tone === "bad" && "text-[#F87171]")}
                data-testid="brief-kpi-day-trend"
              >
                {trend.text}
              </span>
            )}
          </>
        }
      />
      <KpiBox testId="brief-kpi-week" label="Last 7 days" value={gbp(kpis.last7.profit)} sub={plural(kpis.last7.bookings, "booking")} />
      <KpiBox
        testId="brief-kpi-month"
        label="This month"
        value={gbp(kpis.month.profit)}
        sub={`${plural(kpis.month.bookings, "booking")} in ${monthName(kpis.month.monthKey)}`}
      />
      <KpiBox testId="brief-kpi-target" label="Month target" value={targetPercentText(kpis.target)} sub={targetSub(kpis.target)}>
        {percent !== null && (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={Math.min(100, Math.round(percent))} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-[#FBBF24]" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </div>
        )}
      </KpiBox>
      <KpiBox testId="brief-kpi-avg" label="Average profit per booking" value={gbp(kpis.avgPerBooking)} sub="This month" />
    </section>
  );
}
