import type { AutoMessagePurpose } from "@shared/schema";
import { smsRowMatchesPurpose, type SmsRowShape } from "../customer-messaging/customer-messaging.purposes";
import { autoMessagesRepository } from "./auto-messages.repository";
import { isReminderKey } from "./auto-messages.registry";

// What the SENDING paths ask the Messages page's rules. Two questions only:
//   1. Does a saved rule decide whether this message type is on? ("on" / "off" / "legacy" = no rule, use the SMS row.)
//   2. Which extra days should the departure sweep look at?
// A rule row only exists after a manager acted on the Messages page; with none, "legacy" is returned and nothing
// changes. A rules read that FAILS (not "table missing") answers "off": nothing is sent on a guess.

export type RuleVerdict = "on" | "off" | "legacy";

export interface RuleQuestion {
  orgId: string;
  purpose: string;
  triggerDaysBefore?: number;
  bookingId?: string;
}

const LEGACY_PURPOSES: readonly AutoMessagePurpose[] = ["booking_confirmation", "portal_ready", "balance_reminder", "departure_reminder"];
const isLegacyPurpose = (purpose: string): boolean => (LEGACY_PURPOSES as readonly string[]).includes(purpose);

/** Reminder rules are timed: a rule with no days never matches, so it can never fire on a wrong day. */
async function ruleVerdict(q: RuleQuestion): Promise<RuleVerdict> {
  try {
    const rules = await autoMessagesRepository.findRulesForPurpose(q.orgId, q.purpose);
    if (rules.length === 0) return "legacy";
    // One rule per (agency, message type). If old duplicate rows disagree, the "off" wins: an off must always mean off.
    if (rules.some((r) => !r.enabled)) return "off";
    const reminder = isReminderKey(q.purpose);
    const on = rules.some((r) => {
      if (!r.enabled) return false;
      if (!reminder) return true;
      return r.daysOffset !== null && (q.triggerDaysBefore === undefined || r.daysOffset === q.triggerDaysBefore);
    });
    if (!on) return "off";
    // Defence in depth: a rule that says on while the agency's own text-message rows for this type exist and are ALL off
    // (switched off on the SMS templates page) is off. The write side keeps them in step; this catches any drift.
    if (isLegacyPurpose(q.purpose)) {
      const matching = (await autoMessagesRepository.listSmsRows(q.orgId)).filter((r) => smsRowMatchesPurpose(r, q.purpose as AutoMessagePurpose));
      if (matching.length > 0 && !matching.some((r) => r.active)) return "off";
    }
    // A reminder is sent once per booking and purpose for ever: changing the days never re-reminds a booking. The
    // ledger only knows rule-driven sends, so a reminder the log shows as sent earlier (under the old text rows) counts too.
    if (reminder && q.bookingId) {
      const done = await autoMessagesRepository.hasLedgerRow({ orgId: q.orgId, purpose: q.purpose, subjectType: "booking", subjectId: q.bookingId, periodKey: "once" });
      if (done) return "off";
      if (await autoMessagesRepository.hasSentReminderInLog({ orgId: q.orgId, purpose: q.purpose, bookingId: q.bookingId })) return "off";
    }
    return "on";
  } catch (err) {
    console.error("[auto-messages] could not read the message rules; sending nothing:", err);
    return "off";
  }
}

/** Days the sweep should add to its targets: only enabled rules of active agencies. A read failure adds nothing. */
async function listRuleTargetDays(): Promise<number[]> {
  try {
    return await autoMessagesRepository.listEnabledReminderDays();
  } catch (err) {
    console.error("[auto-messages] could not read the reminder rules; the sweep uses the SMS rows only:", err);
    return [];
  }
}

/** Marks this booking as reminded (for rule-driven reminders that the log shows as sent). Never throws. */
async function recordReminderSends(bookingId: string, since: Date): Promise<void> {
  try {
    await autoMessagesRepository.recordReminderSendsFromLog(bookingId, since);
  } catch (err) {
    console.error("[auto-messages] could not record the reminder as sent:", err);
  }
}

export interface SmsRowChange {
  orgId: string;
  userId: string | null;
  /** The row(s) touched, as they were before and after the change (so a row that moved type updates both types). */
  touched: SmsRowShape[];
  /** The active flag changed (or the legacy switch was used). */
  activeChanged: boolean;
  /** The days before departure changed on this row. */
  daysChangedOnRowId?: string;
}

/**
 * The SMS templates page (or the legacy switch) changed SMS rows: keep an EXISTING Messages-page rule for that type in
 * step, so an "off" there stops WhatsApp too. Never creates a rule. Called AFTER the rows were saved; never throws (a
 * failure is logged: the gate's own check still answers off when every text row of a type is off).
 */
async function syncRulesFromSmsRows(change: SmsRowChange): Promise<void> {
  try {
    const rows = await autoMessagesRepository.listSmsRows(change.orgId);
    for (const purpose of LEGACY_PURPOSES) {
      if (!change.touched.some((t) => smsRowMatchesPurpose(t, purpose))) continue;
      const matching = rows.filter((r) => smsRowMatchesPurpose(r, purpose));
      if (matching.length === 0) continue;
      const active = matching.filter((r) => r.active);
      if (change.activeChanged) {
        await autoMessagesRepository.mirrorToExistingRules(change.orgId, purpose, { enabled: active.length > 0 }, change.userId);
      }
      if (change.daysChangedOnRowId && isReminderKey(purpose)) {
        const standsFor = active.length === 1 ? active[0] : matching.length === 1 ? matching[0] : undefined;
        if (standsFor && standsFor.id === change.daysChangedOnRowId && standsFor.triggerDaysBefore !== null) {
          await autoMessagesRepository.mirrorToExistingRules(change.orgId, purpose, { daysOffset: standsFor.triggerDaysBefore }, change.userId);
        }
      }
    }
  } catch (err) {
    console.error("[auto-messages] could not keep the message rule in step with the text message rows:", err);
  }
}

export const autoMessagesGate = { ruleVerdict, listRuleTargetDays, recordReminderSends, syncRulesFromSmsRows };
