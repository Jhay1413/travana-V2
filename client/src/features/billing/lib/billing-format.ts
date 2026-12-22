import type { BillingDetails, BillingInvoiceListItem } from "../types";

const TZ = "Europe/London";

/** Pence as pounds with two decimals: 118800 -> "£1,188.00". Negative amounts keep the minus in front of the pound sign. */
export function formatGbp(cents: number): string {
  const abs = Math.abs(cents) / 100;
  const text = abs.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${cents < 0 ? "-" : ""}£${text}`;
}

/** A plan price: whole pounds when there are no pence ("£99"), two decimals otherwise ("£99.50"). */
export function formatPlanPrice(cents: number): string {
  if (cents % 100 === 0) return `£${(cents / 100).toLocaleString("en-GB")}`;
  return formatGbp(cents);
}

export function formatCount(n: number): string {
  return Math.round(n).toLocaleString("en-GB");
}

function parts(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleDateString("en-GB", { ...options, timeZone: TZ });
}

/** "1 Jan 2027" */
export function formatDay(iso: string | null): string {
  return iso ? parts(iso, { day: "numeric", month: "short", year: "numeric" }) : "";
}

/** "1 January" */
export function formatDayMonth(iso: string | null): string {
  return iso ? parts(iso, { day: "numeric", month: "long" }) : "";
}

/** "March 2024" */
export function formatMonthYear(iso: string | null): string {
  return iso ? parts(iso, { month: "long", year: "numeric" }) : "";
}

/** "Nov 2026" */
export function formatShortMonthYear(iso: string | null): string {
  return iso ? parts(iso, { month: "short", year: "numeric" }) : "";
}

/**
 * An invoice period: "1 to 30 Nov 2026" within one month, "1 Nov 2026 to 31 Dec 2026" across months, a single date when
 * the start and end are the same day (Stripe renewal invoices often are), and "" when neither is known.
 */
export function formatPeriod(startIso: string | null, endIso: string | null): string {
  if (!startIso && !endIso) return "";
  if (!startIso || !endIso) return formatDay(startIso ?? endIso);
  const start = formatDay(startIso);
  const end = formatDay(endIso);
  if (start === end) return start;
  const sameMonth = formatShortMonthYear(startIso) === formatShortMonthYear(endIso);
  if (sameMonth) return `${parts(startIso, { day: "numeric" })} to ${end}`;
  return `${start} to ${end}`;
}

/** How many whole months of the yearly price are free compared with 12 monthly payments (0 when none). */
export function freeMonths(monthlyCents: number, yearlyCents: number | null): number {
  if (yearlyCents === null || monthlyCents <= 0) return 0;
  return Math.max(0, Math.floor((monthlyCents * 12 - yearlyCents) / monthlyCents));
}

/** What paying yearly saves on the plan against 12 monthly payments, in pence (0 when nothing). */
export function yearlySavingsCents(monthlyCents: number, yearlyCents: number | null): number {
  if (yearlyCents === null) return 0;
  return Math.max(0, monthlyCents * 12 - yearlyCents);
}

export type UsageTone = "ok" | "warn" | "over" | "none";

/** No limit -> "none"; over the limit -> "over"; above 85% -> "warn"; otherwise "ok". */
export function usageTone(used: number, limit: number | null): UsageTone {
  if (limit === null || limit <= 0) return "none";
  if (used > limit) return "over";
  return used / limit > 0.85 ? "warn" : "ok";
}

export const USAGE_BAR_COLOURS: Record<UsageTone, string> = { ok: "#10B981", warn: "#F59E0B", over: "#EF4444", none: "#10B981" };

/** Bar width in percent, clamped to 0-100 (0 when there is no limit). */
export function usageBarPercent(used: number, limit: number | null): number {
  if (limit === null || limit <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
}

/** Invoice totals per calendar month (index 0 = January, UTC) for one year; void and draft invoices count for nothing. */
export function monthlyTotals(invoices: Pick<BillingInvoiceListItem, "issuedAt" | "totalCents" | "status">[], year: number): number[] {
  const totals = new Array<number>(12).fill(0);
  for (const inv of invoices) {
    if (!inv.issuedAt || inv.status === "void" || inv.status === "draft") continue;
    const d = new Date(inv.issuedAt);
    if (d.getUTCFullYear() !== year) continue;
    totals[d.getUTCMonth()] += inv.totalCents;
  }
  return totals;
}

/** Bar height in pixels: proportional to the biggest month, 4px for an empty month (the design's grey stub). */
export function barHeightPx(value: number, max: number, maxPx = 62): number {
  if (value <= 0 || max <= 0) return 4;
  return Math.max(4, Math.round((value / max) * maxPx));
}

/** The address on one line: "1 High St, Leeds, LS1 1AA". */
export function joinAddress(d: Pick<BillingDetails, "addressLine1" | "addressLine2" | "city" | "postalCode">): string {
  return [d.addressLine1, d.addressLine2, d.city, d.postalCode].filter((p): p is string => !!p && p.trim() !== "").join(", ");
}

/** "Direct Debit" for Bacs, "card" for everything else. */
export function paymentKind(type: string | null | undefined): "Direct Debit" | "card" {
  return type === "bacs_debit" ? "Direct Debit" : "card";
}

export type PillTone = "paid" | "late" | "due" | "void";

export function invoiceStatusPill(inv: Pick<BillingInvoiceListItem, "status" | "paidLate">): { label: string; tone: PillTone } {
  switch (inv.status) {
    case "paid":
      return inv.paidLate ? { label: "Paid late", tone: "late" } : { label: "Paid", tone: "paid" };
    case "open":
      return { label: "Due", tone: "due" };
    case "uncollectible":
      return { label: "Unpaid", tone: "due" };
    case "void":
      return { label: "Void", tone: "void" };
    case "draft":
      return { label: "Draft", tone: "void" };
  }
}

export const PILL_CLASSES: Record<PillTone, string> = {
  paid: "bg-[#D1FAE5] text-[#047857]",
  late: "bg-[#FEF3C7] text-[#92400E]",
  due: "bg-[#FEE2E2] text-[#B91C1C]",
  void: "bg-[#F1F4F8] text-[#4B5563]",
};

/** First word of a card label ("Visa ending 4242" -> "VISA") for the little badge; "DD" for a Direct Debit. */
export function methodBadge(type: string, label: string): string {
  if (type === "bacs_debit") return "DD";
  const first = label.trim().split(/\s+/)[0] ?? "";
  return first ? first.slice(0, 4).toUpperCase() : "CARD";
}
