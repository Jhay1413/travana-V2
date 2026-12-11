import type { AutoMessageRule } from "@shared/schema";
import { formatUkDate } from "../../../utils/balance-due";
import { customerMessagingRepository } from "../../customer-messaging/customer-messaging.repository";
import { sendScheduledWhatsapp, type BranchOutcome, type ScheduledTemplate } from "../../customer-messaging/customer-messaging-whatsapp.service";
import { customerMessagingService } from "../../customer-messaging/customer-messaging.service";
import type { MessagePurpose } from "../../customer-messaging/customer-messaging.types";
import { buildPortalLink, buildPublicQuoteUrl } from "../../sms/sms.service";
import { isUndefinedTable } from "../auto-messages.repository";
import type { UpcomingContext, UpcomingEntry } from "../auto-messages.types";
import {
  formatUkLongDate,
  isBirthdayOn,
  nextDays,
  quoteSentDayFor,
  returnDay,
  returnDayFor,
  sweepInstantOn,
  ukDateString,
  addDaysToIsoDate,
} from "./scheduled-messages.dates";
import { resolveSendPlan, type SendPlan } from "./scheduled-messages-readiness.service";
import { scheduledMessagesRepository as repo } from "./scheduled-messages.repository";
import {
  SCHEDULED_DAYS,
  SCHEDULED_KEYS,
  emptySummary,
  type LedgerSubject,
  type ScheduledCandidate,
  type ScheduledKey,
  type ScheduledSweepSummary,
} from "./scheduled-messages.types";

// Business logic of the daily sweep for quote follow-up, welcome home and birthday wishes.
//
// A message reaches a customer only when ALL of these hold (each is its own check below; nothing here falls back):
//   1. the agency's rule for the message is enabled                       (repo.listEnabledRules, and again in sendScheduledWhatsapp)
//   2. the rule names an approved template on a connected WhatsApp number (resolveSendPlan)
//   3. the dedupe ledger has no row for the subject                       (repo.hasLedgerRow, and in the selector)
//   4. every existing skip passes: org suspended, opted out, no phone, homeworker-handled, deleted client (sendScheduledWhatsapp),
//      merged client and the deal's homeworker owner (here)
// Any read that fails means nothing is sent for that agency/message.

const NEVER = new Date(0);

interface Spec {
  subjectType: LedgerSubject;
  /** WhatsApp send_failed etc. are counted here; the log row is written by settle(). */
  triggerSource: string;
}

const SPECS: Record<ScheduledKey, Spec> = {
  quote_follow_up: { subjectType: "quote", triggerSource: "cron.scheduled.quote_follow_up" },
  welcome_home: { subjectType: "booking", triggerSource: "cron.scheduled.welcome_home" },
  birthday: { subjectType: "client", triggerSource: "cron.scheduled.birthday" },
};

/** The rule's days, or the default; null when the saved number is outside what the page allows (then nothing is sent). */
export function effectiveDays(key: ScheduledKey, rule: Pick<AutoMessageRule, "daysOffset"> | null): number | null {
  if (key === "birthday") return null;
  const range = SCHEDULED_DAYS[key];
  const days = rule?.daysOffset ?? range.default;
  return Number.isInteger(days) && days >= range.min && days <= range.max ? days : null;
}

/** The ledger period: "once" for a quote or a booking, the UK year for a birthday. */
export function periodKeyFor(key: ScheduledKey, today: string): string {
  return key === "birthday" ? today.slice(0, 4) : "once";
}

function subjectOf(c: ScheduledCandidate): { id: string; type: LedgerSubject } {
  switch (c.kind) {
    case "quote":
      return { id: c.quoteId, type: "quote" };
    case "booking":
      return { id: c.bookingId, type: "booking" };
    case "client":
      return { id: c.clientId, type: "client" };
  }
}

function valuesFor(c: ScheduledCandidate, rule: AutoMessageRule): ScheduledTemplate["values"] {
  // "Send as the agent" only fills the agent-name detail with the deal's owner; otherwise it reads "your travel agent".
  const asAgent = rule.sendAs === "agent";
  switch (c.kind) {
    case "quote":
      return {
        userId: asAgent ? c.ownerUserId : null,
        destination: c.destination,
        departureDate: formatUkDate(c.travelDate),
        quoteUrl: c.token ? buildPublicQuoteUrl(c.token) : undefined,
        quoteValidUntil: c.linkValidUntil ? formatUkLongDate(c.linkValidUntil) : null,
      };
    case "booking":
      return {
        userId: asAgent ? c.ownerUserId : null,
        destination: c.destination,
        departureDate: formatUkDate(c.travelDate),
        bookingReference: c.haysRef || c.supplierRef,
        portalLink: buildPortalLink(),
      };
    case "client":
      return { userId: null, portalLink: buildPortalLink() };
  }
}

type SendResult = "sent" | "skipped" | "failed";

/** Writes the log row for an outcome. Never throws: a log failure must not stop the sweep. */
async function settle(key: ScheduledKey, c: ScheduledCandidate, outcome: BranchOutcome, dedupeKey: string): Promise<void> {
  const purpose: MessagePurpose = key;
  const sent = outcome.status === "sent";
  try {
    if (outcome.reservationId) {
      await customerMessagingRepository.finalizeLog(outcome.reservationId, {
        status: sent ? "sent" : "skipped",
        reason: outcome.status === "skipped" ? outcome.reason : null,
        templateName: outcome.templateName ?? null,
        providerMessageId: outcome.status === "sent" ? outcome.providerMessageId : null,
      });
      return;
    }
    await customerMessagingService.recordOutcome({
      orgId: c.orgId,
      clientId: c.clientId,
      purpose,
      channel: "whatsapp",
      triggerSource: SPECS[key].triggerSource,
      dedupeKey,
      templateName: outcome.templateName ?? null,
      outcome: sent ? { status: "sent" } : { status: "skipped", reason: outcome.reason },
    });
  } catch (err) {
    console.warn("[auto-messages/scheduled] could not write the message log row:", err);
  }
}

function dedupeKeyOf(key: ScheduledKey, c: ScheduledCandidate, today: string): string {
  switch (c.kind) {
    case "quote":
      return `${key}:${c.quoteId}`;
    case "booking":
      return `${key}:${c.bookingId}`;
    case "client":
      return `${key}:${c.clientId}:${today.slice(0, 4)}`;
  }
}

/** One person, one message. Every failure is a skip or a failure count, never a throw. */
async function sendOne(key: ScheduledKey, rule: AutoMessageRule, plan: SendPlan, c: ScheduledCandidate, today: string): Promise<SendResult> {
  const spec = SPECS[key];
  const subject = subjectOf(c);
  const periodKey = periodKeyFor(key, today);
  // Another agency's rule can never act on this person.
  if (c.orgId !== rule.orgId) return "skipped";
  // A merged client has moved to another record: never message the old one.
  if (c.clientStatus !== "active") return "skipped";
  try {
    // The deal's own agent/branch: a deal handled by a homeworker is not followed up (the client-level and booking-level
    // checks happen again inside sendScheduledWhatsapp).
    if (c.kind === "quote" && (await customerMessagingRepository.hasHomeworkerOwner({ orgId: c.orgId, branchIds: c.ownerBranchId ? [c.ownerBranchId] : [], userIds: [c.ownerUserId] }))) {
      return "skipped";
    }
    // The ledger is read strictly: if it cannot be read, nothing is sent.
    if (await repo.hasLedgerRow({ orgId: c.orgId, purpose: key, subjectType: subject.type, subjectId: subject.id, periodKey })) return "skipped";
  } catch (err) {
    console.error(`[auto-messages/scheduled] could not check the ledger; sending nothing for ${key}:`, err);
    return "failed";
  }

  const dedupeKey = dedupeKeyOf(key, c, today);
  let outcome: BranchOutcome;
  try {
    outcome = await sendScheduledWhatsapp(
      {
        orgId: c.orgId,
        clientId: c.clientId,
        purpose: key,
        triggerSource: spec.triggerSource,
        // Each subject is messaged once ever (once per year for a birthday), so the log looks back without limit.
        context: { ...(c.kind === "booking" ? { bookingId: c.bookingId } : {}), dedupeSince: NEVER },
      },
      { templateName: plan.templateName, language: plan.language, channelId: plan.channelId, variables: plan.variables, values: valuesFor(c, rule), dedupeKey },
    );
  } catch (err) {
    console.error(`[auto-messages/scheduled] ${key} send crashed:`, err);
    return "failed";
  }
  await settle(key, c, outcome, dedupeKey);
  if (outcome.status === "skipped") return outcome.reason === "send_failed" ? "failed" : "skipped";

  // Same step as the successful send: remember it so it is never sent again.
  try {
    await repo.insertLedgerRow({ orgId: c.orgId, purpose: key, subjectType: subject.type, subjectId: subject.id, periodKey });
  } catch (err) {
    console.error(`[auto-messages/scheduled] ${key} was sent but the ledger row could not be written (the message log still blocks a repeat):`, err);
  }
  return "sent";
}

async function selectFor(key: ScheduledKey, rule: AutoMessageRule, today: string, now: Date): Promise<ScheduledCandidate[]> {
  const days = effectiveDays(key, rule);
  if (key === "birthday") return repo.findBirthdayCandidates({ orgId: rule.orgId, days: [today], periodKey: periodKeyFor(key, today) });
  if (days === null) return [];
  if (key === "quote_follow_up") {
    const day = quoteSentDayFor(today, days);
    return repo.findQuoteFollowUpCandidates({ orgId: rule.orgId, fromDay: day, toDay: day, now });
  }
  const day = returnDayFor(today, days);
  return repo.findWelcomeHomeCandidates({ orgId: rule.orgId, fromDay: day, toDay: day, now });
}

/**
 * The whole sweep for one run, assuming the caller holds the lock. Only rules an agency has switched on are read.
 * Never throws.
 */
export async function runScheduledSweep(now: Date = new Date()): Promise<ScheduledSweepSummary> {
  const summary = emptySummary();
  const today = ukDateString(now);

  for (const key of SCHEDULED_KEYS) {
    let rules: AutoMessageRule[];
    try {
      rules = await repo.listEnabledRules(key);
    } catch (err) {
      console.error(`[auto-messages/scheduled] could not read the ${key} rules; sending nothing:`, err);
      continue;
    }
    for (const rule of rules) {
      summary.rulesChecked += 1;
      try {
        const planned = await resolveSendPlan(key, rule);
        if (!planned.ok) {
          summary.rulesBlocked += 1;
          continue;
        }
        const candidates = await selectFor(key, rule, today, now);
        summary.candidates += candidates.length;
        for (const candidate of candidates) {
          const result = await sendOne(key, rule, planned.plan, candidate, today);
          if (result === "sent") summary.sent += 1;
          else if (result === "failed") summary.failed += 1;
          else summary.skipped += 1;
        }
      } catch (err) {
        summary.failed += 1;
        console.error(`[auto-messages/scheduled] ${key} sweep for org ${rule.orgId} failed:`, err);
      }
    }
  }
  return summary;
}

// ── "Coming up": the same selectors over the next 7 days ──

const UPCOMING_FETCH = 200;

const fullName = (c: { firstName: string; surename: string }): string => `${c.firstName} ${c.surename}`.trim();

async function orEmpty(work: () => Promise<UpcomingEntry[]>): Promise<UpcomingEntry[]> {
  try {
    return await work();
  } catch (err) {
    // Not in the database yet: nothing is due. Any other failure is real.
    if (isUndefinedTable(err)) return [];
    throw err;
  }
}

export async function upcomingFor(key: ScheduledKey, ctx: UpcomingContext): Promise<UpcomingEntry[]> {
  const today = ukDateString(ctx.now);
  const windowDays = nextDays(today, 8); // today .. today + 7
  const lastDay = windowDays[windowDays.length - 1] ?? today;
  return orEmpty(async () => {
    if (key === "birthday") {
      const rows = await repo.findBirthdayCandidates({ orgId: ctx.orgId, days: windowDays, periodKey: today.slice(0, 4), limit: UPCOMING_FETCH });
      return rows
        .flatMap((c) => {
          const day = windowDays.find((d) => isBirthdayOn(c.dob, d));
          return day ? [{ who: fullName(c), destination: null, sendAt: sweepInstantOn(day) }] : [];
        })
        .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime())
        .slice(0, ctx.limit);
    }
    const days = effectiveDays(key, { daysOffset: ctx.days });
    if (days === null) return [];
    if (key === "quote_follow_up") {
      // Quotes sent on day D are followed up on D + days, which has to fall inside the window; nothing is sent in the future.
      const fromDay = quoteSentDayFor(today, days);
      const toDay = [today, quoteSentDayFor(lastDay, days)].sort()[0] ?? today;
      if (toDay < fromDay) return [];
      const rows = await repo.findQuoteFollowUpCandidates({ orgId: ctx.orgId, fromDay, toDay, now: ctx.now, limit: UPCOMING_FETCH });
      return rows.map((c) => ({ who: fullName(c), destination: c.destination, sendAt: sweepInstantOn(addDaysToIsoDate(ukDateString(c.sentAt), days)) }));
    }
    const rows = await repo.findWelcomeHomeCandidates({ orgId: ctx.orgId, fromDay: returnDayFor(today, days), toDay: returnDayFor(lastDay, days), now: ctx.now, limit: UPCOMING_FETCH });
    return rows.map((c) => ({ who: fullName(c), destination: c.destination, sendAt: sweepInstantOn(addDaysToIsoDate(returnDay(c.travelDate, c.nights), days)) }));
  });
}
