import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, lte, not, or, sql } from "drizzle-orm";
import { db } from "../../config/database";
import {
  autoMessageRules,
  autoMessageSends,
  booking as bookingTable,
  bookingDepartureChecks,
  branches,
  clientTable,
  customerMessageLog,
  organization,
  orgMessageSettings,
  smsTemplatesTable,
  transaction as transactionTable,
  userOrgRoles,
  whatsappTemplateDrafts,
  type AutoMessageRule,
  type InsertAutoMessageRule,
} from "@shared/schema";

// Repository: database access for the Messages page's automatic messages. Reads of the new tables treat "table does
// not exist" as "no rows" (so deploying before the database update changes nothing); writes to them say so.
// Every query that touches a customer is scoped by org_id.

/** The new tables are not in the database yet, so a save cannot work. */
export class RulesUnavailableError extends Error {
  constructor() {
    super("auto_message_rules is not available");
    this.name = "RulesUnavailableError";
  }
}

export function isUndefinedTable(err: unknown): boolean {
  const codeOf = (e: unknown): unknown => (typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined);
  const cause = typeof err === "object" && err !== null ? (err as { cause?: unknown }).cause : undefined;
  return codeOf(err) === "42P01" || codeOf(cause) === "42P01";
}

async function emptyIfMissing<T>(empty: T, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isUndefinedTable(err)) return empty;
    throw err;
  }
}

async function writeOrUnavailable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isUndefinedTable(err)) throw new RulesUnavailableError();
    throw err;
  }
}

export type RulePatch = Partial<
  Pick<InsertAutoMessageRule, "enabled" | "daysOffset" | "sendAs" | "smsBody" | "templateName" | "templateChannelId" | "templateLanguage">
>;

export interface SmsRuleRow {
  id: string;
  active: boolean;
  autoTrigger: string;
  category: string;
  triggerDaysBefore: number | null;
  body: string;
}

export interface UpcomingBookingRow {
  bookingId: string;
  travelDate: string;
  destination: string | null;
  firstName: string;
  surename: string;
}

const SMS_TRIGGERS = ["on_booking_create", "on_pin_set", "days_before_departure"] as const;
const REMINDER_PURPOSES = ["balance_reminder", "departure_reminder"] as const;

export const autoMessagesRepository = {
  // ── rules ──

  async listRules(orgId: string): Promise<AutoMessageRule[]> {
    return emptyIfMissing([], () => db.select().from(autoMessageRules).where(eq(autoMessageRules.orgId, orgId)));
  },

  /** Throws on a real database error; a missing table reads as no rows. */
  async findRulesForPurpose(orgId: string, purpose: string): Promise<AutoMessageRule[]> {
    return emptyIfMissing([], () =>
      db.select().from(autoMessageRules).where(and(eq(autoMessageRules.orgId, orgId), eq(autoMessageRules.purpose, purpose))),
    );
  },

  /**
   * One rule per (agency, purpose), enforced by the unique index: inserts one starting from `seed`, or on conflict
   * applies the patch to the existing row. Switching OFF also switches off every other row of the pair (old duplicate rows).
   */
  async upsertRule(
    orgId: string,
    purpose: string,
    patch: RulePatch,
    seed: { enabled: boolean; daysOffset: number | null },
    userId: string | null,
  ): Promise<AutoMessageRule> {
    return writeOrUnavailable(async () => {
      const [row] = await db
        .insert(autoMessageRules)
        .values({ orgId, purpose, enabled: seed.enabled, daysOffset: seed.daysOffset, ...patch, updatedBy: userId })
        .onConflictDoUpdate({
          target: [autoMessageRules.orgId, autoMessageRules.purpose],
          set: { ...patch, updatedBy: userId, updatedAt: new Date() },
        })
        .returning();
      if (!row) throw new Error("auto_message_rules upsert returned no row");
      if (patch.enabled === false) {
        await db
          .update(autoMessageRules)
          .set({ enabled: false, updatedBy: userId, updatedAt: new Date() })
          .where(and(eq(autoMessageRules.orgId, orgId), eq(autoMessageRules.purpose, purpose)));
      }
      return row;
    });
  },

  /**
   * Keeps an EXISTING rule in step with a change made on the SMS templates page (or the legacy switch). Never creates a
   * rule. Updates every row of the pair. Returns how many rows changed (0 = no rule, nothing to mirror). A missing table is 0.
   */
  async mirrorToExistingRules(orgId: string, purpose: string, patch: { enabled?: boolean; daysOffset?: number }, userId: string | null): Promise<number> {
    if (patch.enabled === undefined && patch.daysOffset === undefined) return 0;
    return emptyIfMissing(0, async () => {
      const rows = await db
        .update(autoMessageRules)
        .set({ ...patch, updatedBy: userId, updatedAt: new Date() })
        .where(and(eq(autoMessageRules.orgId, orgId), eq(autoMessageRules.purpose, purpose)))
        .returning({ id: autoMessageRules.id });
      return rows.length;
    });
  },

  /** Days of every enabled, timed reminder rule of an active agency (for the departure sweep). */
  async listEnabledReminderDays(): Promise<number[]> {
    return emptyIfMissing([], async () => {
      const rows = await db
        .selectDistinct({ days: autoMessageRules.daysOffset })
        .from(autoMessageRules)
        .innerJoin(organization, eq(organization.id, autoMessageRules.orgId))
        .where(
          and(
            eq(autoMessageRules.enabled, true),
            eq(organization.isActive, true),
            inArray(autoMessageRules.purpose, [...REMINDER_PURPOSES]),
            isNotNull(autoMessageRules.daysOffset),
          ),
        );
      return rows.map((r) => r.days).filter((d): d is number => typeof d === "number");
    });
  },

  // ── dedupe ledger ──

  async hasLedgerRow(input: { orgId: string; purpose: string; subjectType: "quote" | "booking" | "client" | "conversation"; subjectId: string; periodKey: string }): Promise<boolean> {
    return emptyIfMissing(false, async () => {
      const [row] = await db
        .select({ id: autoMessageSends.id })
        .from(autoMessageSends)
        .where(
          and(
            eq(autoMessageSends.orgId, input.orgId),
            eq(autoMessageSends.purpose, input.purpose),
            eq(autoMessageSends.subjectType, input.subjectType),
            eq(autoMessageSends.subjectId, input.subjectId),
            eq(autoMessageSends.periodKey, input.periodKey),
          ),
        )
        .limit(1);
      return Boolean(row);
    });
  },

  /** Was this reminder already SENT for this booking, on any date? (customer_message_log, dedupe key purpose:bookingId). A missing table reads as no. */
  async hasSentReminderInLog(input: { orgId: string; purpose: string; bookingId: string }): Promise<boolean> {
    return emptyIfMissing(false, async () => {
      const [row] = await db
        .select({ id: customerMessageLog.id })
        .from(customerMessageLog)
        .where(
          and(
            eq(customerMessageLog.orgId, input.orgId),
            eq(customerMessageLog.purpose, input.purpose),
            eq(customerMessageLog.status, "sent"),
            eq(customerMessageLog.dedupeKey, `${input.purpose}:${input.bookingId}`),
          ),
        )
        .limit(1);
      return Boolean(row);
    });
  },

  /**
   * After a sweep send: writes a ledger row for every reminder of this booking that the log shows as SENT since `since`
   * and whose agency has an enabled timed rule for it. Idempotent. A missing table is ignored.
   */
  async recordReminderSendsFromLog(bookingId: string, since: Date): Promise<void> {
    await emptyIfMissing(undefined, async () => {
      await db.execute(sql`insert into auto_message_sends (org_id, purpose, subject_type, subject_id, period_key)
        select distinct l.org_id, l.purpose, 'booking', ${bookingId}::text, 'once'
        from customer_message_log l
        join auto_message_rules r on r.org_id = l.org_id and r.purpose = l.purpose and r.enabled = true and r.days_offset is not null
        where l.status = 'sent' and l.purpose in ('balance_reminder', 'departure_reminder')
          and l.dedupe_key = l.purpose || ':' || ${bookingId}::text and l.created_at >= ${since}
        on conflict do nothing`);
    });
  },

  // ── settings ──

  async getQuietHours(orgId: string): Promise<boolean> {
    return emptyIfMissing(false, async () => {
      const [row] = await db.select({ on: orgMessageSettings.quietHoursEnabled }).from(orgMessageSettings).where(eq(orgMessageSettings.orgId, orgId)).limit(1);
      return row?.on === true;
    });
  },

  async setQuietHours(orgId: string, on: boolean, userId: string | null): Promise<boolean> {
    return writeOrUnavailable(async () => {
      await db
        .insert(orgMessageSettings)
        .values({ orgId, quietHoursEnabled: on, updatedBy: userId })
        .onConflictDoUpdate({ target: orgMessageSettings.orgId, set: { quietHoursEnabled: on, updatedBy: userId, updatedAt: new Date() } });
      return on;
    });
  },

  // ── the SMS rows behind the five built-in messages ──

  async listSmsRows(orgId: string): Promise<SmsRuleRow[]> {
    return db
      .select({
        id: smsTemplatesTable.id,
        active: smsTemplatesTable.active,
        autoTrigger: smsTemplatesTable.autoTrigger,
        category: smsTemplatesTable.category,
        triggerDaysBefore: smsTemplatesTable.triggerDaysBefore,
        body: smsTemplatesTable.body,
      })
      .from(smsTemplatesTable)
      .where(and(eq(smsTemplatesTable.orgId, orgId), inArray(smsTemplatesTable.autoTrigger, [...SMS_TRIGGERS])));
  },

  /** Changes the body and/or days of ONE SMS row of this agency. */
  async updateSmsRow(orgId: string, id: string, patch: { body?: string; triggerDaysBefore?: number }): Promise<number> {
    const rows = await db
      .update(smsTemplatesTable)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(smsTemplatesTable.orgId, orgId), eq(smsTemplatesTable.id, id)))
      .returning({ id: smsTemplatesTable.id });
    return rows.length;
  },

  // ── numbers ──

  /** Sent messages per purpose since `since` (customer_message_log). A missing table reads as zero. */
  async countSentSince(orgId: string, since: Date): Promise<Record<string, number>> {
    return emptyIfMissing({}, async () => {
      const rows = await db
        .select({ purpose: customerMessageLog.purpose, n: sql<number>`count(*)::int` })
        .from(customerMessageLog)
        .where(and(eq(customerMessageLog.orgId, orgId), eq(customerMessageLog.status, "sent"), gte(customerMessageLog.createdAt, since)))
        .groupBy(customerMessageLog.purpose);
      return Object.fromEntries(rows.map((r) => [r.purpose, Number(r.n)]));
    });
  },

  /** The details a template was authored with (details[i] = {{i+1}}) when it was made on the Messages page; null when unknown. */
  async findLiveTemplateDetails(orgId: string, channelId: string, name: string): Promise<string[] | null> {
    return emptyIfMissing<string[] | null>(null, async () => {
      const [row] = await db
        .select({ details: whatsappTemplateDrafts.details })
        .from(whatsappTemplateDrafts)
        .where(
          and(
            eq(whatsappTemplateDrafts.orgId, orgId),
            eq(whatsappTemplateDrafts.channelId, channelId),
            eq(whatsappTemplateDrafts.name, name),
            eq(whatsappTemplateDrafts.state, "live"),
          ),
        )
        .limit(1);
      return Array.isArray(row?.details) ? (row.details as string[]) : null;
    });
  },

  // ── "Coming up" for the departure-timed reminders ──

  /**
   * Bookings departing between two dates (inclusive) whose client would actually receive this reminder: this
   * agency's, live, not opted out, with a phone, not handled by a homeworker, not already reminded (ledger) and,
   * for balance reminders, not fully paid. Soonest first.
   */
  async listUpcomingReminderBookings(input: { orgId: string; purpose: "balance_reminder" | "departure_reminder"; fromDate: string; toDate: string; limit: number }): Promise<UpcomingBookingRow[]> {
    const { orgId } = input;
    const base = [
      eq(clientTable.orgId, orgId),
      eq(bookingTable.is_active, true),
      eq(transactionTable.is_active, true),
      gte(bookingTable.travel_date, input.fromDate),
      lte(bookingTable.travel_date, input.toDate),
      isNull(clientTable.deletedAt),
      eq(clientTable.smsOptIn, true),
      sql`regexp_replace(coalesce(${clientTable.phoneNumber}, ''), '\\D', '', 'g') <> ''`,
      not(
        exists(
          db
            .select({ x: sql`1` })
            .from(branches)
            .where(
              and(
                eq(branches.organizationId, orgId),
                eq(branches.branchType, "homeworker"),
                or(eq(branches.id, clientTable.branchId), eq(branches.id, transactionTable.branch_id)),
              ),
            ),
        ),
      ),
      not(
        exists(
          db
            .select({ x: sql`1` })
            .from(userOrgRoles)
            .where(
              and(
                eq(userOrgRoles.orgId, orgId),
                eq(userOrgRoles.role, "homeworker"),
                or(eq(userOrgRoles.userId, clientTable.createdBy), eq(userOrgRoles.userId, transactionTable.user_id)),
              ),
            ),
        ),
      ),
    ];
    const notReminded = not(
      exists(
        db
          .select({ x: sql`1` })
          .from(autoMessageSends)
          .where(
            and(
              eq(autoMessageSends.orgId, orgId),
              eq(autoMessageSends.purpose, input.purpose),
              eq(autoMessageSends.subjectType, "booking"),
              eq(autoMessageSends.subjectId, sql`${bookingTable.id}::text`),
              eq(autoMessageSends.periodKey, "once"),
            ),
          ),
      ),
    );
    const notFullyPaid = not(
      exists(
        db
          .select({ x: sql`1` })
          .from(bookingDepartureChecks)
          .where(and(eq(bookingDepartureChecks.bookingId, bookingTable.id), eq(bookingDepartureChecks.fullyPaid, true))),
      ),
    );
    const run = (extra: ReturnType<typeof not>[]): Promise<UpcomingBookingRow[]> =>
      db
        .select({
          bookingId: bookingTable.id,
          travelDate: bookingTable.travel_date,
          destination: bookingTable.title,
          firstName: clientTable.firstName,
          surename: clientTable.surename,
        })
        .from(bookingTable)
        .innerJoin(transactionTable, eq(bookingTable.transaction_id, transactionTable.id))
        .innerJoin(clientTable, eq(clientTable.id, transactionTable.client_id))
        .where(and(...base, ...extra))
        .orderBy(asc(bookingTable.travel_date), asc(bookingTable.id))
        .limit(input.limit);
    const extras = input.purpose === "balance_reminder" ? [notReminded, notFullyPaid] : [notReminded];
    try {
      return await run(extras);
    } catch (err) {
      // The ledger or the departures checklist is not in the database yet: nothing is excluded by it.
      if (!isUndefinedTable(err)) throw err;
      return run([]);
    }
  },
};

/**
 * Points an existing rule at a newer version of its template (an edited template was approved). Touches only the three
 * template columns of that one rule, scoped by agency, and never creates a rule. A missing table changes nothing (0).
 */
export async function repointRuleTemplate(
  orgId: string,
  ruleId: string,
  next: { templateName: string; templateLanguage: string },
  userId: string | null,
): Promise<number> {
  return emptyIfMissing(0, async () => {
    const rows = await db
      .update(autoMessageRules)
      .set({ templateName: next.templateName, templateLanguage: next.templateLanguage, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(autoMessageRules.orgId, orgId), eq(autoMessageRules.id, ruleId)))
      .returning({ id: autoMessageRules.id });
    return rows.length;
  });
}
