import { gbp, gbp2, plural } from "./money";

export interface TargetCardInput {
  /** The month target; 0 = not set. */
  target: number;
  monthProfit: number;
  workingDaysLeft: number;
  /** This month's profit per booking; 0 when there are no bookings. */
  avgPerBooking: number;
  monthName: string;
}

export interface TargetCardModel {
  kind: "none" | "reached" | "progress";
  title: string;
  chip: string;
  /** Percent shown inside the ring (can exceed 100). */
  pct: number;
  /** Ring fill, 0 to 1. */
  ringFraction: number;
  /** SVG stroke-dasharray for the filled arc (circumference 314). */
  dash: string;
  ringOf: string;
  ringAria: string;
  madeThisMonth: string;
  stillToMake: string;
  /** Sentence under the ring, split so the bold part can be styled. "none" shows the Set a target link instead. */
  sentence: { lead: string; bold: string; tail: string };
}

const CIRCUMFERENCE = 314;

/** Everything the dark target card shows, including its edge cases. */
export function buildTargetCard(input: TargetCardInput): TargetCardModel {
  const { target, monthProfit, workingDaysLeft, avgPerBooking, monthName } = input;
  const hasTarget = target > 0;
  const remaining = hasTarget ? Math.max(0, target - monthProfit) : 0;
  // Never 100% while something is still to go, and never negative (the money figures keep the real value).
  const rawPct = hasTarget ? Math.max(0, (monthProfit / target) * 100) : 0;
  const pct = remaining > 0 ? Math.floor(rawPct) : Math.round(rawPct);
  const ringFraction = hasTarget ? Math.min(1, Math.max(0, monthProfit / target)) : 0;
  const kind = !hasTarget ? "none" : remaining <= 0 ? "reached" : "progress";

  let sentence: TargetCardModel["sentence"];
  if (kind === "none") {
    sentence = { lead: "No target is set for this month. ", bold: "", tail: "" };
  } else if (kind === "reached") {
    sentence = { lead: "", bold: "Target reached", tail: " for this month." };
  } else if (workingDaysLeft <= 0) {
    sentence = { lead: "There are no working days left this month, with ", bold: `${gbp(remaining)} still to make`, tail: "." };
  } else {
    const perDay = remaining / workingDaysLeft;
    const bookingsADay = avgPerBooking > 0 ? Math.ceil(perDay / avgPerBooking) : null;
    sentence = {
      lead: "That is about ",
      bold: `${gbp(perDay)} a working day`,
      tail: bookingsADay === null ? "." : `, or roughly ${bookingsADay} ${bookingsADay === 1 ? "booking" : "bookings"} a day at your average of ${gbp2(avgPerBooking)}.`,
    };
  }

  return {
    kind,
    title: `${monthName} target`,
    chip: workingDaysLeft > 0 ? `${plural(workingDaysLeft, "working day")} left` : "No working days left",
    pct,
    ringFraction,
    dash: `${Math.round(ringFraction * CIRCUMFERENCE)} ${CIRCUMFERENCE}`,
    ringOf: hasTarget ? `of ${gbp(target)}` : "No target",
    ringAria: hasTarget ? `${pct}% of target reached` : "No target set",
    madeThisMonth: gbp(monthProfit),
    stillToMake: gbp(remaining),
    sentence,
  };
}
