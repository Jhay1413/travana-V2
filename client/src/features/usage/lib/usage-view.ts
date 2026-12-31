/** Pure view logic of the Monthly usage page. Money is in pence and is an estimate: nothing is billed. */
import type { PlanFitView, UsageAlertSettingsView, UsageHistoryMonth, UsageMetric, UsageMetricMonth, UsageMonthView } from "../types";

export const METRIC_STYLE: Record<UsageMetric, { glyph: string; color: string; tint: string; short: string; noun: string }> = {
  whatsapp: { glyph: "W", color: "#047857", tint: "#D1FAE5", short: "WhatsApp", noun: "WhatsApp messages" },
  sms: { glyph: "T", color: "#1D4ED8", tint: "#DBEAFE", short: "texts", noun: "text messages" },
  social: { glyph: "S", color: "#BE185D", tint: "#FCE7F3", short: "social posts", noun: "social posts" },
  scrape: { glyph: "D", color: "#B45309", tint: "#FEF3C7", short: "scrapes", noun: "deal scrapes" },
};

const RED = "#B91C1C";
const GREEN = "#047857";
const MUTED = "#4B5563";
const INK = "#1F2937";

export const AGENT_COLOURS = ["#2D4262", "#B45309", "#047857", "#7C3AED", "#1D4ED8", "#BE185D"] as const;

export const DASH = "—";

/* ------------------------------ formatting ------------------------------ */

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString("en-GB");
}

/** Pence as pounds: 1234 -> "£12.34". */
export function formatPounds(pence: number): string {
  return `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A price per extra: under £1 in pence ("4p"), otherwise pounds. */
export function formatUnitPrice(pence: number): string {
  return pence < 100 ? `${pence}p` : formatPounds(pence);
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/* -------------------------------- months -------------------------------- */

const utcDate = (month: string, day = 1): Date => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, day));
};

const format = (date: Date, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date);

/** "2026-01" shifted by -1 -> "2025-12". */
export function shiftMonth(month: string, by: number): string {
  const d = utcDate(month);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}

/** "December 2026". */
export function monthLabel(month: string): string {
  return format(utcDate(month), { month: "long", year: "numeric" });
}

export function monthName(month: string): string {
  return format(utcDate(month), { month: "long" });
}

/** A history row's month: the year is only said when it is not the current one. */
export function historyMonthLabel(month: string, currentMonth: string): string {
  return month.slice(0, 4) === currentMonth.slice(0, 4) ? monthName(month) : monthLabel(month);
}

/** "1 November 2026" from YYYY-MM-DD. */
export function longDate(date: string): string {
  return format(utcDate(date.slice(0, 7), Number(date.slice(8, 10))), { day: "numeric", month: "long", year: "numeric" });
}

/** "31 Dec": the last day of the month. */
export function monthEndLabel(month: string, daysInMonth: number): string {
  return `${daysInMonth} ${format(utcDate(month), { month: "long" }).slice(0, 3)}`;
}

export function monthSubLabel(view: Pick<UsageMonthView, "month" | "isCurrentMonth" | "todayDay">): string {
  return view.isCurrentMonth ? `So far, to ${view.todayDay} ${monthName(view.month)}` : "Final figures";
}

/* --------------------------------- cards -------------------------------- */

type ViewContext = Pick<UsageMonthView, "month" | "isCurrentMonth" | "todayDay" | "daysInMonth">;

export interface Pill {
  text: string;
  background: string;
  color: string;
}

/** No pill when there is nothing to be on track against. */
export function statusPill(m: Pick<UsageMetricMonth, "status" | "used" | "allowance">): Pill | null {
  if (m.used === null || m.allowance === null) return null;
  if (m.status === "over") return { text: "Over", background: "#FEE2E2", color: RED };
  if (m.status === "will_go_over") return { text: "Will go over", background: "#FEF3C7", color: "#92400E" };
  return { text: "On track", background: "#D1FAE5", color: GREEN };
}

export function usedText(used: number | null): string {
  return used === null ? DASH : formatNumber(used);
}

export function allowanceText(allowance: number | null, source?: UsageMetricMonth["allowanceSource"]): string {
  if (source === "unlimited") return "Unlimited";
  return allowance === null ? "No allowance set" : `of ${formatNumber(allowance)}`;
}

/** The card's progress bar; null when there is no figure or allowance to compare. */
export function progressBar(metric: UsageMetric, used: number | null, allowance: number | null): { width: number; color: string } | null {
  if (used === null || allowance === null) return null;
  const ratio = allowance > 0 ? used / allowance : used > 0 ? Number.POSITIVE_INFINITY : 0;
  return {
    width: Math.min(100, Math.round(ratio * 100)),
    color: ratio > 1 ? "#EF4444" : ratio > 0.8 ? "#F59E0B" : METRIC_STYLE[metric].color,
  };
}

/** How far through the month today is, as a percentage; only shown for the current month. */
export function paceMarker(view: ViewContext): number | null {
  return view.isCurrentMonth ? Math.round((view.todayDay / view.daysInMonth) * 100) : null;
}

const daysToGo = (n: number): string => `${n} ${n === 1 ? "day" : "days"} to go`;

export function leftText(m: Pick<UsageMetricMonth, "used" | "allowance">, view: ViewContext): string {
  if (m.used === null) return "";
  const remaining = view.isCurrentMonth ? daysToGo(view.daysInMonth - view.todayDay) : "";
  if (m.allowance === null) return remaining;
  if (m.used > m.allowance) return `${formatNumber(m.used - m.allowance)} over allowance`;
  return [`${formatNumber(m.allowance - m.used)} left`, remaining].filter(Boolean).join(" · ");
}

export function projectionText(
  m: Pick<UsageMetricMonth, "used" | "allowance" | "projection">,
  view: ViewContext,
): { text: string; color: string } {
  if (m.used === null) return { text: "", color: MUTED };
  const over = m.allowance !== null && m.used > m.allowance;
  if (view.isCurrentMonth) {
    if (m.projection === null) return { text: "", color: MUTED };
    const color = m.allowance === null ? MUTED : over || m.projection > m.allowance ? RED : GREEN;
    return { text: `About ${formatNumber(m.projection)} by ${monthEndLabel(view.month, view.daysInMonth)}`, color };
  }
  if (m.allowance === null) return { text: "", color: MUTED };
  return over ? { text: "Went over", color: RED } : { text: "Stayed within", color: GREEN };
}

export function costLine(m: UsageMetricMonth, view: ViewContext): string {
  if (m.used === null || m.allowance === null) return "";
  const figure = view.isCurrentMonth ? (m.projection ?? m.used) : m.used;
  if (figure <= m.allowance && m.used <= m.allowance) return view.isCurrentMonth ? "No estimated extra so far" : "No estimated extra";
  if (m.pricePence === null) return "No price per extra set";
  const each = ` at ${formatUnitPrice(m.pricePence)} each`;
  if (!view.isCurrentMonth) return `Estimated extra: ${formatPounds(m.extraSoFarPence ?? 0)}${each}`;
  const soFar = m.used > m.allowance ? `Estimated extra so far: ${formatPounds(m.extraSoFarPence ?? 0)}, ` : "No estimated extra yet, ";
  return `${soFar}about ${formatPounds(m.projectedExtraPence ?? m.extraSoFarPence ?? 0)} by month end${each}`;
}

/* -------------------------------- banner -------------------------------- */

export interface OverBanner {
  metric: UsageMetric;
  text: string;
  button: string;
}

/** The first metric over its allowance, in the current month only. */
export function overBanner(view: UsageMonthView): OverBanner | null {
  if (!view.isCurrentMonth) return null;
  const m = view.metrics.find((x) => x.used !== null && x.allowance !== null && x.used > x.allowance);
  if (!m || m.used === null || m.allowance === null) return null;
  const style = METRIC_STYLE[m.metric];
  let text = `You’re ${formatNumber(m.used - m.allowance)} ${style.noun} over your allowance with ${daysToGo(view.daysInMonth - view.todayDay)}.`;
  const extra = m.projectedExtraPence ?? m.extraSoFarPence;
  if (m.pricePence !== null && extra !== null) {
    text += ` At this pace that’s an estimated ${formatPounds(extra)} extra, at ${formatUnitPrice(m.pricePence)} each. Travana doesn’t bill extras yet.`;
  }
  return { metric: m.metric, text, button: `See ${style.short} usage` };
}

/* --------------------------------- chart -------------------------------- */

export interface ChartBar {
  day: number;
  label: string;
  tip: string;
  /** Percentage of the chart's height. */
  height: number;
  /** A day still to come: striped, at this pace. */
  projected: boolean;
  over: boolean;
}

export interface ChartModel {
  bars: ChartBar[];
  /** Height of the allowance line as a percentage; null when there is no allowance. */
  allowanceLine: number | null;
}

/** The running total per day; days after today (current month) carry it on at the same pace. */
export function chartModel(m: Pick<UsageMetricMonth, "daily" | "allowance">, view: ViewContext): ChartModel {
  const todayDay = view.isCurrentMonth ? view.todayDay : view.daysInMonth;
  const used = m.daily.find((d) => d.day === todayDay)?.total ?? 0;
  const pace = used / todayDay;
  const projectedEnd = view.isCurrentMonth ? pace * view.daysInMonth : used;
  const top = Math.max((m.allowance ?? 0) * 1.15, projectedEnd * 1.05, 1);
  const short = monthName(view.month).slice(0, 3);
  const bars = m.daily.map((d) => {
    const projected = d.day > todayDay;
    const total = projected ? used + pace * (d.day - todayDay) : d.total;
    return {
      day: d.day,
      label: d.day % 5 === 1 || d.day === view.daysInMonth ? String(d.day) : "",
      tip: `${d.day} ${short}: ${projected ? `about ${formatNumber(total)} at this pace` : `${formatNumber(total)} used by then`}`,
      height: Math.max(2, Math.round((total / top) * 100)),
      projected,
      over: !projected && m.allowance !== null && total > m.allowance,
    };
  });
  return { bars, allowanceLine: m.allowance === null ? null : Math.round((m.allowance / top) * 100) };
}

export interface Breakdown {
  /** False = the month has no day-by-day figures at all, so the panels show only the note. */
  hasFigures: boolean;
  /** Said on the panels when the month is not (wholly) covered by the recorded breakdowns. */
  note: string | null;
}

export function breakdownState(month: string, breakdownFrom: string | null, m: Pick<UsageMetricMonth, "daily">): Breakdown {
  const hasFigures = m.daily.length > 0;
  if (breakdownFrom === null) {
    return { hasFigures, note: hasFigures ? null : "Day-by-day, by-type and by-agent figures start once usage is recorded." };
  }
  const partial = !hasFigures || `${month}-01` < breakdownFrom;
  return { hasFigures, note: partial ? `Day-by-day, by-type and by-agent figures start on ${longDate(breakdownFrom)}.` : null };
}

/** Bar widths relative to the biggest row. */
export function shareWidth(count: number, max: number): number {
  return max > 0 ? Math.round((count / max) * 100) : 0;
}

/* ------------------------- history, fit, allowance ----------------------- */

export function historyCell(cell: UsageHistoryMonth["metrics"][UsageMetric]): { text: string; color: string; weight: number } {
  const text =
    cell.used === null ? DASH : cell.allowance === null ? formatNumber(cell.used) : `${formatNumber(cell.used)} / ${formatNumber(cell.allowance)}`;
  return { text, color: cell.over ? RED : INK, weight: cell.over ? 600 : 400 };
}

export function historyExtra(pence: number): string {
  return pence > 0 ? formatPounds(pence) : DASH;
}

export function verdictColor(kind: PlanFitView["verdict"]["kind"]): string {
  return kind === "consider_upgrade" ? "#B45309" : GREEN;
}

/** The sentence over the allowance rows: only says "included in the plan" when every figure can come from it. */
export function allowanceIntro(planName: string, metrics: Pick<UsageMetricMonth, "allowanceSource">[]): string {
  return metrics.some((m) => m.allowanceSource === "agency" || m.allowanceSource === "unlimited")
    ? `Your monthly allowances on Travana ${planName}. Resets on the 1st.`
    : `Included in Travana ${planName} every month. Resets on the 1st.`;
}

export function allowanceRow(
  m: Pick<UsageMetricMonth, "allowance" | "allowanceSource" | "pricePence">,
): { allowance: string; price: string | null; note: string | null } {
  return {
    note: m.allowanceSource === "agency" ? "(your own allowance)" : null,
    allowance: m.allowanceSource === "unlimited" ? "Unlimited" : m.allowance === null ? "No allowance set" : `${formatNumber(m.allowance)} a month`,
    price: m.allowance === null || m.pricePence === null ? null : `then ${formatUnitPrice(m.pricePence)} each`,
  };
}

/** The email switches cannot be used before they load, while one is saving, or by a Super Admin looking in. */
export function alertSwitchDisabled(settings: Pick<UsageAlertSettingsView, "viewOnly"> | undefined, saving: boolean): boolean {
  return !settings || settings.viewOnly || saving;
}

export const TIPS: Record<UsageMetric, string[]> = {
  whatsapp: [
    "Send balance reminders by email first, and WhatsApp only if they haven’t paid after 3 days.",
    "Put everything into one reply. Every message you send counts.",
    "Send quote links by email to clients who prefer email.",
  ],
  sms: [
    "Use WhatsApp for clients who have it. It’s already in your plan.",
    "Send one departure reminder instead of two.",
    "Let clients sign in with an email link instead of a text code.",
  ],
  social: [
    "Plan posts for the week so you don’t post the same deal twice.",
    "Posting to Facebook and Instagram counts as two posts, so only post to both when the offer suits both.",
  ],
  scrape: [
    "Scrape the hotel page once and copy the quote for other clients.",
    "Check the deal is the right one before you click the scraper.",
    "Agents scraping lots of searches can save deals to the quote first and scrape later.",
  ],
};
