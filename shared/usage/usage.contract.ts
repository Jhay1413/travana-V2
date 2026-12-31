/**
 * Monthly usage contract shared by server and client (the Monthly usage page).
 * Usage is recorded as events; allowances and prices per extra are display only: nothing is billed or capped.
 */
import { z } from "zod";

export const USAGE_METRICS = ["whatsapp", "sms", "social", "scrape"] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];

export const USAGE_METRIC_LABELS: Record<UsageMetric, string> = {
  whatsapp: "WhatsApp messages",
  sms: "Text messages",
  social: "Social posts",
  scrape: "Deal scrapes",
};

/** What a usage event was. Deal scrapes are not listed: their type is free text (the supplier or host). */
export const USAGE_TYPE_LABELS = {
  inbox_reply: "Two-way chats with clients",
  quote_link: "Quote links",
  balance_reminder: "Balance reminders",
  update: "Updates",
  portal_sign_in: "Sign-in codes",
  booking_confirmation: "Booking confirmations",
  portal_ready: "Portal ready",
  departure_reminder: "Departure reminders",
  quote_follow_up: "Quote follow-ups",
  welcome_home: "Welcome home",
  birthday: "Birthday messages",
  out_of_hours: "Out-of-hours replies",
  ai_reply: "AI replies",
  manual: "Sent by hand",
  test: "Test sends",
  facebook: "Facebook",
  instagram: "Instagram",
  other: "Other",
} as const;
export type UsageTypeKey = keyof typeof USAGE_TYPE_LABELS;

/** The label for a type; anything unlisted (a scrape's supplier or host) is shown as it is. */
export function usageTypeLabel(type: string): string {
  return Object.prototype.hasOwnProperty.call(USAGE_TYPE_LABELS, type) ? USAGE_TYPE_LABELS[type as UsageTypeKey] : type;
}

export const USAGE_SOURCES = ["manual", "auto", "ai"] as const;
export const usageSourceSchema = z.enum(USAGE_SOURCES);
export type UsageSource = z.infer<typeof usageSourceSchema>;

/** ?month=YYYY-MM (a London calendar month). Missing = the current month. */
export const usageMonthQuerySchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must be YYYY-MM").optional(),
});
export type UsageMonthQuery = z.infer<typeof usageMonthQuerySchema>;

export const alertSettingsBodySchema = z
  .object({
    emailAt80: z.boolean(),
    emailWhenOver: z.boolean(),
  })
  .strict();
export type AlertSettingsBody = z.infer<typeof alertSettingsBodySchema>;

/** The two email switches (PUT /usage/alert-settings). Both are on for an agency that never saved them. */
export type UsageAlertSettings = AlertSettingsBody;

/** GET /usage/alert-settings. `viewOnly` = a Super Admin signed in as the agency, who cannot change them. */
export interface UsageAlertSettingsView extends UsageAlertSettings {
  viewOnly: boolean;
}

/** How many past months the page can be moved back to from the current one. */
export const USAGE_MONTHS_BACK = 6;

/** "over" = already past the allowance; "will_go_over" = current month only, at this pace. */
export type UsageStatus = "over" | "will_go_over" | "on_track";

/** One London day of a month. `total` is the running total up to and including the day. */
export interface UsageDay {
  /** YYYY-MM-DD */
  date: string;
  day: number;
  count: number;
  total: number;
}

export interface UsageTypeRow {
  type: string;
  label: string;
  count: number;
}

export interface UsageAgentRow {
  /** null = sent by the system (automatic messages, AI assistant). */
  userId: string | null;
  name: string;
  count: number;
}

/** One metric's card and breakdowns for a month. Money is in pence and is an estimate: nothing is billed. */
export interface UsageMetricMonth {
  metric: UsageMetric;
  label: string;
  /** null = not tracked for this month (social posts and scrapes before tracking began). */
  used: number | null;
  /** null = no allowance set. */
  allowance: number | null;
  /**
   * Where the allowance came from. WhatsApp: the agency's own figure wins over the plan's. Texts: the agency's figure
   * only when changed from the default, else the plan's. Social and scrapes: plan only. "unlimited" = the Super Admin
   * lifted the WhatsApp or text allowance for this agency (allowance is then null).
   */
  allowanceSource: "agency" | "plan" | "unlimited" | null;
  /** Price per extra; null = none set. */
  pricePence: number | null;
  /** Month-end figure at this pace; current month only. */
  projection: number | null;
  /** null when there is no allowance, no price or no figure. */
  extraSoFarPence: number | null;
  /** As extraSoFarPence, on the projection; current month only. */
  projectedExtraPence: number | null;
  status: UsageStatus;
  /** Every day of the month, or empty when the month comes from the older monthly totals. */
  daily: UsageDay[];
  byType: UsageTypeRow[];
  byAgent: UsageAgentRow[];
}

/** GET /usage/month. */
export interface UsageMonthView {
  /** YYYY-MM (London) */
  month: string;
  isCurrentMonth: boolean;
  /** Today's day of the month; for a past month, the last day. */
  todayDay: number;
  daysInMonth: number;
  planName: string;
  /** The London day (YYYY-MM-DD) of the agency's first recorded usage event, or null when there is none. */
  breakdownFrom: string | null;
  /** One per metric, in USAGE_METRICS order. */
  metrics: UsageMetricMonth[];
}

export interface UsageHistoryCell {
  used: number | null;
  allowance: number | null;
  over: boolean;
}

export interface UsageHistoryMonth {
  /** YYYY-MM */
  month: string;
  metrics: Record<UsageMetric, UsageHistoryCell>;
  /** All metrics, against today's allowances and prices (texts: plus that month's granted credits). */
  extraPence: number;
}

/** GET /usage/months?months=6: the months before the current one, newest first. */
export interface UsageHistoryView {
  months: UsageHistoryMonth[];
}

export interface PlanFitPlan {
  code: string;
  name: string;
  monthlyPricePence: number;
}

export type PlanFitVerdictKind = "stay" | "consider_upgrade" | "top_plan";

/** GET /usage/plan-fit. */
export interface PlanFitView {
  extraThisMonthAtPacePence: number;
  averageExtraLast6Pence: number;
  currentPlan: PlanFitPlan;
  /** The cheapest active public plan priced above the current one, with the extras still due on it at this pace. */
  nextPlan: (PlanFitPlan & { extraAtPacePence: number }) | null;
  verdict: { kind: PlanFitVerdictKind; text: string };
}
