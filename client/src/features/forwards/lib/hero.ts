import { gbp, plural } from "@/lib/money";
import type { ForwardsOverview } from "../types";
import { monthName, shortWindow } from "./dates";
import { arrowPct, growthOnLastYear, type GrowthTone } from "./growth";

export interface HeroPill {
  text: string;
  tone: GrowthTone;
}

export interface HeroModel {
  next: { label: string; value: string; pill: HeroPill | null; sub: string };
  stats: Array<{ key: string; label: string; value: string; sub: string }>;
}

export function buildHero(o: ForwardsOverview): HeroModel {
  const nextName = monthName(o.nextMonth.month);
  const nextGrowth = growthOnLastYear(o.nextMonth.commission, o.nextMonth.lastYearCommission);
  const yearGrowth = growthOnLastYear(o.next12.commission, o.next12.lastYearCommission);
  const biggest = o.biggestMonth;

  return {
    next: {
      label: `Next month, ${nextName}`,
      value: gbp(o.nextMonth.commission),
      pill: nextGrowth ? { text: `${arrowPct(nextGrowth)} on ${nextName} last year`, tone: nextGrowth.tone } : null,
      sub: `${plural(o.nextMonth.bookings, "booking")} departing ${shortWindow(o.nextMonth.travelFrom, o.nextMonth.travelTo)}`,
    },
    stats: [
      {
        key: "this-month",
        label: `Expected this month, ${monthName(o.currentMonth.month)}`,
        value: gbp(o.currentMonth.commission),
        sub: `${gbp(o.currentMonth.inSoFar)} in so far · ${gbp(o.currentMonth.toCome)} to come`,
      },
      {
        key: "next-12",
        label: "Next 12 months of commission",
        value: gbp(o.next12.commission),
        sub:
          o.next12.lastYearCommission !== null && yearGrowth
            ? `${arrowPct(yearGrowth)} on last year (${gbp(o.next12.lastYearCommission)})`
            : "No figure for last year",
      },
      {
        key: "biggest",
        label: "Biggest month ahead",
        value: gbp(biggest?.commission ?? 0),
        sub: biggest ? `Paid in ${monthName(biggest.month)}` : "No commission booked yet",
      },
    ],
  };
}
