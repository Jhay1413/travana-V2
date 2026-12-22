import type {
  BalanceDetail,
  BalancePayment,
  BalanceRow,
  BulkResult,
  DueChange,
  PaymentRowMethod,
  ReminderChannel,
  ReminderStage,
  SendOutcome,
} from "../types";
import { formatDay, formatDayMonth, formatStamp, formatStampDay } from "./dates";
import { formatPence } from "./money";
import { STAGE_LABELS, STAGE_COLORS, isOwing } from "./status";
import { pluralise } from "./text";

export const METHOD_LABELS: Record<PaymentRowMethod, string> = {
  card: "Card",
  bank_transfer: "Bank transfer",
  cash: "Cash",
  wallet_credit: "Wallet credit",
};

/** The three methods staff can pick when recording (wallet credit is added by the system). */
export const PICKABLE_METHODS = ["card", "bank_transfer", "cash"] as const;

/** "Majorca · HAY10446 · 2 passengers" (blank parts left out). */
export function tripLine(row: Pick<BalanceRow, "destination" | "haysRef" | "passengers">): string {
  return [row.destination, row.haysRef, row.passengers > 0 ? pluralise(row.passengers, "passenger") : null].filter(Boolean).join(" · ");
}

export interface SoonText {
  text: string;
  color: string;
  weight: 400 | 600;
}

/** Under the departure date: "Travels in 6 days" (red) when owing and within 2 weeks, else "In 40 days". */
export function soonText(row: Pick<BalanceRow, "daysToTravel" | "status">): SoonText {
  const owing = isOwing(row.status);
  const urgent = owing && row.daysToTravel <= 14;
  const n = row.daysToTravel;
  const when = n <= 0 ? "Today" : `In ${pluralise(n, "day")}`;
  return { text: urgent ? (n <= 0 ? "Travels today" : `Travels in ${pluralise(n, "day")}`) : when, color: urgent ? "#B91C1C" : "#4B5563", weight: urgent ? 600 : 400 };
}

/** Under the due date: "Paid", "3 days late", "Today", "In 5 days". */
export function dueInText(row: Pick<BalanceRow, "status" | "daysToDue">): string {
  if (row.status === "paid") return "Paid";
  if (row.status === "no_total") return "";
  if (row.daysToDue < 0) return `${pluralise(-row.daysToDue, "day")} late`;
  if (row.daysToDue === 0) return "Today";
  return `In ${pluralise(row.daysToDue, "day")}`;
}

/** "Moved from 4 Dec" on a booking whose due date was moved. */
export function movedNote(row: Pick<BalanceRow, "movedFrom" | "status">): string | null {
  return row.movedFrom && isOwing(row.status) ? `Moved from ${formatDayMonth(row.movedFrom)}` : null;
}

export function ofTotalText(row: Pick<BalanceRow, "totalPence" | "pctPaid">): string {
  return `of ${formatPence(row.totalPence)} · ${row.pctPaid}% paid`;
}

/** "1st reminder sent 28 Nov at 09:40 · 2nd reminder sent 6 Dec at 10:02", or "" when none have gone. */
export function sentText(row: Pick<BalanceRow, "reminders" | "status">): string {
  if (!isOwing(row.status)) return "";
  return [...row.reminders.sent]
    .sort((a, b) => a.stage - b.stage)
    .map((s) => `${STAGE_LABELS[s.stage]} sent ${formatStamp(s.at)}`.trim())
    .join(" · ");
}

/** The green text on a paid row: "Paid Sat 12 Dec by card". */
export function paidText(row: Pick<BalanceRow, "lastPayment" | "paidVia">, today: string): string {
  if (row.lastPayment) {
    return `Paid ${formatDay(row.lastPayment.paidAt, today)} by ${METHOD_LABELS[row.lastPayment.method].toLowerCase()}`;
  }
  return row.paidVia === "tick" ? "Marked as paid" : "Paid";
}

export interface Fact {
  k: string;
  v: string;
  s: string;
  c: string;
}

/** The four small boxes: Agent, Passengers, Balance due, Departs. */
export function drawerFacts(d: BalanceDetail, today: string): Fact[] {
  const owing = isOwing(d.status);
  return [
    { k: "Agent", v: d.agent?.name ?? "Not assigned", s: "", c: "#4B5563" },
    { k: "Passengers", v: String(d.passengers), s: "", c: "#4B5563" },
    {
      k: "Balance due",
      v: formatDay(d.dueDate, today, true),
      s: dueInText(d).replace(/^Today$/, "Due today"),
      c: owing && d.daysToDue < 0 ? "#B91C1C" : "#4B5563",
    },
    {
      k: "Departs",
      v: formatDay(d.travelDate, today, true),
      s: d.daysToTravel <= 0 ? "Today" : `In ${pluralise(d.daysToTravel, "day")}`,
      c: owing && d.daysToTravel <= 14 ? "#B91C1C" : "#4B5563",
    },
  ];
}

/** The booking page's headline: "Paid in full", "No price set" (no total and not paid), else what is still to pay. */
export function bookingPaymentsStatus(d: { paidInFull: boolean; totalPence: number; stillToPayPence: number }): string {
  if (d.paidInFull) return "Paid in full";
  if (d.totalPence <= 0) return "No price set";
  return `${formatPence(d.stillToPayPence)} still to pay`;
}

/** "£1,800 paid of £2,400". */
export function paidOfText(d: Pick<BalanceRow, "paidPence" | "totalPence">): string {
  return `${formatPence(d.paidPence)} paid of ${formatPence(d.totalPence)}`;
}

/** A note when payments (or a later price change) put the paid amount above the total. */
export function overpaidNote(d: Pick<BalanceRow, "paidPence" | "totalPence">): string | null {
  return d.totalPence > 0 && d.paidPence > d.totalPence ? `${formatPence(d.paidPence - d.totalPence)} more than the total` : null;
}

/** The pill text above the amount box of a payment row: "Deposit · Card". */
export function paymentTitle(p: Pick<BalancePayment, "label" | "method">): string {
  if (p.method === "wallet_credit") return "Wallet credit";
  return `${p.label} · ${METHOD_LABELS[p.method]}`;
}

/** The small badge on a payment topped up from an iSell check: "From iSell", with the check's day when known. Null otherwise. */
export function isellBadge(p: Pick<BalancePayment, "fromIsell" | "isellCheckedOn">): string | null {
  if (!p.fromIsell) return null;
  return p.isellCheckedOn ? `From iSell · checked ${formatDayMonth(p.isellCheckedOn)}` : "From iSell";
}

export function paymentWhen(p: Pick<BalancePayment, "paidAt" | "note">, today: string): string {
  const day = formatDay(p.paidAt, today, true);
  return p.note ? `${day} · ${p.note}` : day;
}

/** Wallet credit rows come from the booking itself and can't be changed here. */
export function isEditablePayment(p: Pick<BalancePayment, "editable">): boolean {
  return p.editable;
}

/** Newest payment first. */
export function newestFirst(payments: BalancePayment[]): BalancePayment[] {
  return [...payments].sort((a, b) => (a.paidAt === b.paidAt ? (b.createdAt ?? "").localeCompare(a.createdAt ?? "") : b.paidAt.localeCompare(a.paidAt)));
}

/** "Moved 4 Dec → 11 Dec on 2 Dec: Waiting on a bonus payment". */
export function dueChangeLine(c: DueChange): string {
  const on = formatStampDay(c.at);
  return `Moved ${formatDayMonth(c.from)} → ${formatDayMonth(c.to)}${on ? ` on ${on}` : ""}${c.reason ? `: ${c.reason}` : ""}`;
}

export type StageRowState = "sent" | "next" | "pending";

export interface StageRow {
  stage: ReminderStage;
  label: string;
  state: StageRowState;
  when: string;
  color: string;
}

/** The three reminder rows of the drawer: "Sent 28 Nov at 09:40", "Next" or "Not sent". */
export function stageRows(d: Pick<BalanceRow, "reminders" | "status">): StageRow[] {
  const owing = isOwing(d.status);
  return ([1, 2, 3] as const).map((stage) => {
    const sent = d.reminders.sent.find((s) => s.stage === stage);
    const state: StageRowState = sent ? "sent" : owing && d.reminders.nextStage === stage ? "next" : "pending";
    return {
      stage,
      label: STAGE_LABELS[stage],
      state,
      when: sent ? `Sent ${formatStamp(sent.at)}` : state === "next" ? "Next" : "Not sent",
      color: STAGE_COLORS[stage].bg,
    };
  });
}

export function channelName(channel: ReminderChannel | "whatsapp" | "sms"): string {
  return channel === "sms" ? "text message" : "WhatsApp";
}

export type OutcomeTone = "success" | "warning" | "error";

export interface OutcomeView {
  tone: OutcomeTone;
  text: string;
  /** The wa.me link and the text for a fallback; staff open it to send by hand. */
  fallback: { waLink: string; text: string } | null;
}

/** What a reminder press says on the page. A fallback counts as sent (the stage moved) but needs the link opened. */
export function reminderOutcomeView(outcome: SendOutcome, stage: ReminderStage, clientName: string, stillToPayPence: number): OutcomeView {
  const label = STAGE_LABELS[stage];
  if (outcome.status === "sent") {
    return { tone: "success", text: `${label} sent to ${clientName} for ${formatPence(stillToPayPence)} by ${channelName(outcome.channel)}.`, fallback: null };
  }
  if (outcome.status === "fallback") {
    return {
      tone: "warning",
      text: `${clientName} couldn’t be reached from Travana. Open WhatsApp to send the ${label.toLowerCase()} yourself.`,
      fallback: { waLink: outcome.waLink, text: outcome.text },
    };
  }
  return { tone: "error", text: outcome.message, fallback: null };
}

/** The line after moving a due date; "told" says whether the client message was asked for. */
export function moveOutcomeView(args: {
  clientName: string;
  stillToPayPence: number;
  newDue: string;
  today: string;
  restarted: boolean;
  hadReminders: boolean;
  told: SendOutcome | null;
}): OutcomeView {
  const { clientName, stillToPayPence, newDue, today, restarted, hadReminders, told } = args;
  let text = `${clientName}’s balance of ${formatPence(stillToPayPence)} is now due ${formatDay(newDue, today, true)}.`;
  if (restarted && hadReminders) text += " Reminders start again from the 1st.";
  if (!told) return { tone: "success", text, fallback: null };
  if (told.status === "sent") return { tone: "success", text: `${text} They’ve been sent the new date by ${channelName(told.channel)}.`, fallback: null };
  if (told.status === "fallback") {
    return { tone: "warning", text: `${text} Open WhatsApp to send them the new date yourself.`, fallback: { waLink: told.waLink, text: told.text } };
  }
  return { tone: "warning", text: `${text} The client was not told: ${told.message}`, fallback: null };
}

export interface BulkView {
  sentText: string;
  notSentText: string;
  /** "37 more still to remind..." when the press hit the cap, else "". */
  remainingText: string;
  tone: OutcomeTone;
}

/** The result of "Send next reminder to every overdue client". Not sent clients keep their stage. */
export function bulkResultView(result: BulkResult): BulkView {
  const sent = result.results.filter((r) => r.outcome.status !== "not_sent");
  const notSent = result.results.filter((r) => r.outcome.status === "not_sent");
  const sentText = sent.length > 0 ? `${pluralise(sent.length, "reminder")} sent: ${sent.map((r) => `${r.clientName} (${STAGE_LABELS[r.stage].toLowerCase()})`).join(", ")}.` : "";
  const notSentText =
    notSent.length > 0
      ? `${notSent.length} not sent: ${notSent.map((r) => `${r.clientName} (${r.outcome.status === "not_sent" ? r.outcome.message : ""})`).join(", ")}.`
      : "";
  const remainingText = result.remaining > 0 ? `${result.remaining} more still to remind. Press the button again to send the next batch.` : "";
  return { sentText, notSentText, remainingText, tone: notSent.length === 0 ? "success" : sent.length === 0 ? "error" : "warning" };
}
