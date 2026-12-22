import type {
  BookingIsellChecksView,
  IsellCheckRequestResult,
  IsellCheckView,
  IsellComparisonLine,
  IsellReceiptsExtras,
  IsellReceiptView,
  IsellRefundView,
  IsellRequestView,
} from "../types";

// Pure helpers behind the booking panel (no React): wording, status and the "what disagrees" rules.

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** £1,234 or £1,234.56 from whole pence. */
export function pounds(pence: number): string {
  const sign = pence < 0 ? "-" : "";
  const abs = Math.abs(Math.round(pence));
  const rest = abs % 100;
  return `${sign}£${Math.floor(abs / 100).toLocaleString("en-GB")}${rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`}`;
}

/** "26 Nov 2026" from YYYY-MM-DD (or the date part of an ISO stamp); "" when it cannot be read. */
export function shortDay(ymd: string | null): string {
  if (!ymd) return "";
  const [y, m, d] = ymd.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return "";
  return `${d} ${MON[m - 1]} ${y}`;
}

const LONDON_STAMP = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "18 Dec 2026, 09:18" in UK time from an ISO timestamp; "" when it cannot be read. */
export function stamp(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : LONDON_STAMP.format(date).replace(" at ", ", ");
}

/** A due date for display: "Not set" when iSell shows none. */
export function dueDay(ymd: string | null): string {
  return ymd ? shortDay(ymd) : "Not set";
}

export type StatusTone = "paid" | "due" | "overdue";

/** The status line staff read: "Paid", "Balance Due £X" or "Balance overdue £X" (the server derived the status in London time). */
export function statusLine(check: Pick<IsellCheckView, "balanceStatus" | "balanceDuePence">): { text: string; tone: StatusTone } {
  if (check.balanceStatus === "paid") return { text: "Paid", tone: "paid" };
  if (check.balanceStatus === "overdue") return { text: `Balance overdue ${pounds(check.balanceDuePence)}`, tone: "overdue" };
  // iSell shows no due date: only the balance is stated, never "due" or "overdue".
  if (check.balanceStatus === null) return { text: `Balance ${pounds(check.balanceDuePence)}`, tone: "due" };
  return { text: `Balance Due ${pounds(check.balanceDuePence)}`, tone: "due" };
}

/** "£500 by Cash on 26 Nov 2026"; the parts that are not known are left out. */
export function depositLine(check: Pick<IsellCheckView, "depositPaidPence" | "depositMethod" | "depositDate">): string {
  const parts = [pounds(check.depositPaidPence)];
  if (check.depositMethod) parts.push(`by ${check.depositMethod}`);
  if (check.depositDate) parts.push(`on ${shortDay(check.depositDate)}`);
  return parts.join(" ");
}

/** Server flags first (they are the checks Travana ran itself), then the ones the check itself reported, each once, nothing empty. */
export function flagMessages(check: Pick<IsellCheckView, "serverFlags" | "grokFlags">): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const text of [...check.serverFlags.map((f) => f.message), ...check.grokFlags]) {
    const clean = text.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out;
}

export function email(check: Pick<IsellCheckView, "emailPresent">): string {
  if (check.emailPresent === null) return "";
  return check.emailPresent ? "Email on file in iSell" : "No email address in iSell";
}

/** "4 (2 adults, 1 child, 1 infant)"; "" when the check has no party (an overview check). */
export function partyLine(party: IsellCheckView["party"]): string {
  if (!party) return "";
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return `${party.total} (${n(party.adults, "adult", "adults")}, ${n(party.children, "child", "children")}, ${n(party.infants, "infant", "infants")})`;
}

/** "Hotel, Resort"; "" when neither is known. */
export function hotelLine(check: Pick<IsellCheckView, "hotelName" | "resort"> | null): string {
  if (!check) return "";
  return [check.hotelName, check.resort].filter(Boolean).join(", ");
}

/** The muted line saying where the hotel / party / email come from (the money always comes from the newest check). */
export function bookingDetailsNote(latestFull: Pick<IsellCheckView, "checkedAt"> | null): string {
  return latestFull ? `Booking details from the full check on ${shortDay(latestFull.checkedAt)}` : "Overview check only — no booking details read";
}

/** The label of a history row's check kind: an overview check is labelled "Overview", a full one has no label. */
export function scopeLabel(check: Pick<IsellCheckView, "scope">): string {
  if (check.scope === "receipts") return "Receipts";
  return check.scope === "overview" ? "Overview" : "";
}

/** A comparison cell: pence as pounds, a date as a short day. */
export function comparisonValue(line: IsellComparisonLine, side: "ours" | "theirs"): string {
  const value = line[side];
  if (value === null || value === "") return "Not set";
  if (line.unit === "pence") return typeof value === "number" ? pounds(value) : "Not set";
  return shortDay(String(value)) || "Not set";
}

export function disagreements(comparison: IsellComparisonLine[] | null): IsellComparisonLine[] {
  return (comparison ?? []).filter((l) => l.differs);
}

export type RequestTone = "waiting" | "no_reply" | "done";

/**
 * Where Travana's own request stands: still waiting to be read (open), given up on after three asks ("no reply"), or answered.
 * Looks at the newest request (they arrive newest first); null when Travana never asked.
 */
export function requestState(requests: IsellRequestView[]): { text: string; tone: RequestTone } | null {
  const open = requests.find((r) => r.status === "open");
  if (open) {
    const asked = open.attempts > 0 ? `, asked ${open.attempts} time${open.attempts === 1 ? "" : "s"}` : "";
    return { text: `Check requested on ${shortDay(open.firstRequestedOn)}${asked}, waiting for iSell`, tone: "waiting" };
  }
  const latest = requests[0];
  if (!latest) return null;
  if (latest.status === "no_reply") return { text: `iSell could not be read for the check requested on ${shortDay(latest.firstRequestedOn)}`, tone: "no_reply" };
  return { text: `Check requested on ${shortDay(latest.firstRequestedOn)} was answered`, tone: "done" };
}

/** How long after "Check iSell now" the panel keeps asking for the result (the reader normally answers within ~2 minutes). */
export const ISELL_WAIT_POLL_MINUTES = 15;
/** How often the panel asks while it waits. */
export const ISELL_WAIT_POLL_MS = 5_000;

/**
 * True while the booking waits for iSell: an open request made in the last ISELL_WAIT_POLL_MINUTES. The panel polls only then,
 * so an old request that never got an answer does not keep the page polling.
 */
export function isWaitingForIsell(requests: ReadonlyArray<Pick<IsellRequestView, "status" | "requestedAt">> | undefined, now: Date = new Date()): boolean {
  return (requests ?? []).some((r) => {
    if (r.status !== "open") return false;
    const asked = Date.parse(r.requestedAt);
    return Number.isFinite(asked) && now.getTime() - asked < ISELL_WAIT_POLL_MINUTES * 60_000;
  });
}

const COOLDOWN_MINUTES = 10;

/** The iSell deposit and balance lines of the Costings card, from the latest check. */
export function costingsFigures(latest: IsellCheckView): { depositAmount: string; depositDetail: string; balanceAmount: string; balanceStatus: { text: string; tone: StatusTone }; dueText: string } {
  const detail = [latest.depositMethod ? `by ${latest.depositMethod}` : "", latest.depositDate ? `on ${shortDay(latest.depositDate)}` : ""].filter(Boolean).join(" ");
  return {
    depositAmount: pounds(latest.depositPaidPence),
    depositDetail: detail,
    balanceAmount: pounds(latest.balanceDuePence),
    balanceStatus: statusLine(latest),
    dueText: `iSell due date ${dueDay(latest.paymentDueDate)}`,
  };
}

/** Whole minutes since `iso` (at least 1, so "0 min ago" is never shown). */
export function minutesAgo(iso: string, now: Date): number {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(1, Math.floor((now.getTime() - t) / 60_000));
}

/** The small muted line under the iSell figures: a waiting request wins, then the last check, else "Not checked yet". */
export function checkedLine(latest: Pick<IsellCheckView, "checkedAt"> | null, requests: IsellRequestView[], now: Date): string {
  const open = requests.find((r) => r.status === "open");
  if (open) return `Check requested ${minutesAgo(open.requestedAt, now) < 60 ? `${minutesAgo(open.requestedAt, now)} min ago` : stamp(open.requestedAt)}`;
  if (latest) return `Checked ${shortDay(latest.checkedAt)}`;
  return "Not checked yet";
}

/**
 * The "Check iSell now" button: why it is disabled (shown as its tooltip) and what it says. The server enforces the same
 * rules; this only saves the round trip. The last manual request is the newest manual row (requests arrive newest first).
 */
export function requestButtonState(input: {
  hasHaysRef: boolean;
  grokSetUp: boolean;
  /** The server's reason the agency's way of reading iSell cannot be asked right now (platform not connected, paused, plan). */
  blockedMessage?: string | null;
  requests: IsellRequestView[];
  now: Date;
}): { disabled: boolean; tooltip: string | null; label: string } {
  const idle = "Check iSell now";
  if (!input.hasHaysRef) return { disabled: true, tooltip: "Add a HAY reference to this booking first", label: idle };
  if (input.blockedMessage) return { disabled: true, tooltip: input.blockedMessage, label: idle };
  if (!input.grokSetUp) return { disabled: true, tooltip: "Save your iSell login on the Integrations page", label: idle };
  const lastManual = input.requests.filter((r) => r.reason === "manual").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  if (lastManual) {
    const elapsedMs = input.now.getTime() - new Date(lastManual.requestedAt).getTime();
    // The request time is the server's (database) clock, this is the browser's: a clock that is a little behind makes the
    // request look slightly in the future. That still counts as just requested, so only a large gap either way is ignored.
    const window = COOLDOWN_MINUTES * 60_000;
    if (elapsedMs > -window && elapsedMs < window) {
      const text = `Requested ${minutesAgo(lastManual.requestedAt, input.now)} min ago`;
      return { disabled: true, tooltip: text, label: text };
    }
  }
  return { disabled: false, tooltip: null, label: idle };
}

/**
 * The booking's checks with a just-pressed manual request put in at once (from the POST reply), so the button and the
 * "Check requested" line update before the re-read arrives. Replaces an older manual row of the same day.
 */
export function withManualRequest(view: BookingIsellChecksView, result: IsellCheckRequestResult): BookingIsellChecksView {
  const day = result.requestedAt.slice(0, 10);
  const pending: IsellRequestView = {
    id: `pending-manual-${result.requestedAt}`,
    reason: "manual",
    targetDate: day,
    firstRequestedOn: day,
    requestedAt: result.requestedAt,
    status: "open",
    attempts: result.dispatchStatus === "not_configured" || result.dispatchStatus === "queued" ? 0 : 1,
    dispatchStatus: result.dispatchStatus,
  };
  return { ...view, requests: [pending, ...view.requests.filter((r) => !(r.reason === "manual" && r.targetDate === day))] };
}

export function reasonLabel(reason: IsellRequestView["reason"]): string {
  if (reason === "manual") return "Manual";
  return reason === "after_booking" ? "After booking" : "Before balance due";
}

/**
 * The flags of the newest FULL check that the latest (overview) check cannot repeat: passenger, lead, party and costings
 * problems. Empty when the latest check is the full one, there is none, or every message is already shown for latest.
 */
export function fullCheckFlags(latest: Pick<IsellCheckView, "id" | "serverFlags" | "grokFlags"> | null, latestFull: Pick<IsellCheckView, "id" | "checkedAt" | "serverFlags" | "grokFlags"> | null): { heading: string; flags: string[] } | null {
  if (!latest || !latestFull || latest.id === latestFull.id) return null;
  const shown = new Set(flagMessages(latest).map((m) => m.toLowerCase()));
  const flags = flagMessages(latestFull).filter((m) => !shown.has(m.toLowerCase()));
  return flags.length === 0 ? null : { heading: `From the full check on ${shortDay(latestFull.checkedAt)}`, flags };
}

/** "Deposit paid" for a full check, "Paid so far" for an overview check (it shows the total paid, not a deposit). */
export function paidLabel(check: Pick<IsellCheckView, "scope">): string {
  return check.scope === "overview" || check.scope === "receipts" ? "Paid so far" : "Deposit paid";
}

/** A check read from the Receipts page by Travana's own iSell reader (it lists every receipt, not just a deposit). */
export function isReceiptsCheck(check: Pick<IsellCheckView, "scope">): boolean {
  return check.scope === "receipts";
}

type WithReceipts = IsellCheckView & IsellReceiptsExtras;

/** The receipts of a "receipts" check, in the order iSell lists them; empty for any other check. */
export function receiptsOf(check: IsellCheckView): IsellReceiptView[] {
  return isReceiptsCheck(check) ? ((check as WithReceipts).receipts ?? []) : [];
}

export function refundsOf(check: IsellCheckView): IsellRefundView[] {
  return isReceiptsCheck(check) ? ((check as WithReceipts).refunds ?? []) : [];
}

/** "£206.70 by Direct Debit Subscription on 20 Oct 2026"; the parts that are not known are left out. */
export function receiptLine(r: Pick<IsellReceiptView, "date" | "method" | "totalPence">): string {
  const parts = [pounds(r.totalPence)];
  if (r.method) parts.push(`by ${r.method}`);
  const day = shortDay(r.date);
  if (day) parts.push(`on ${day}`);
  return parts.join(" ");
}

/** A refund line: the amount may be unknown (the page did not show it). */
export function refundLine(r: IsellRefundView): string {
  const parts = [r.amountPence === null ? "Refund" : `Refund ${pounds(r.amountPence)}`];
  if (r.method) parts.push(`by ${r.method}`);
  const day = r.date ? shortDay(r.date) : "";
  if (day) parts.push(`on ${day}`);
  return parts.join(" ");
}

/** What the receipts add up to, in whole pence (negative receipts are shown but never counted as money in). */
export function receiptsTotalPence(receipts: IsellReceiptView[]): number {
  return receipts.reduce((sum, r) => (r.totalPence > 0 ? sum + r.totalPence : sum), 0);
}
