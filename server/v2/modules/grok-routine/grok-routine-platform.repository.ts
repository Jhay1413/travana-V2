import { eq, sql } from "drizzle-orm";
import { db } from "../../config/database";
import { PLATFORM_GROK_ROUTINE_ISELL, platformGrokRoutine } from "@shared/schema";
import type { PlatformGrokRoutineRow } from "@shared/schema";
import type { GrokRoutineWrite } from "./grok-routine.repository";

const KEY = PLATFORM_GROK_ROUTINE_ISELL;

export const grokRoutinePlatformRepository = {
  async find(): Promise<PlatformGrokRoutineRow | null> {
    const [row] = await db.select().from(platformGrokRoutine).where(eq(platformGrokRoutine.key, KEY)).limit(1);
    return row ?? null;
  },

  /** Creates or replaces the one platform routine setup. */
  async upsert(data: GrokRoutineWrite): Promise<PlatformGrokRoutineRow> {
    const [row] = await db
      .insert(platformGrokRoutine)
      .values({ key: KEY, ...data })
      .onConflictDoUpdate({ target: platformGrokRoutine.key, set: { ...data, updatedAt: sql`now()` } })
      .returning();
    return row;
  },

  /** Remembers how the last trigger went (sent | failed; error text without secrets). */
  async recordTrigger(status: string, error: string | null, at: Date): Promise<void> {
    // `at` is the app server's clock, the same one claimWake stamps and compares, so the two never disagree.
    await db
      .update(platformGrokRoutine)
      .set({ lastTriggeredAt: at, lastStatus: status, lastError: error, updatedAt: sql`now()` })
      .where(eq(platformGrokRoutine.key, KEY));
  },

  /**
   * A Send test's outcome: the status line only. last_triggered_at is NOT moved, because a test carries no work: moving it
   * would make the wake sweeper treat checks pressed before the test as already announced, and never send them.
   */
  async recordTestOutcome(status: string, error: string | null): Promise<void> {
    await db
      .update(platformGrokRoutine)
      .set({ lastStatus: status, lastError: error, updatedAt: sql`now()` })
      .where(eq(platformGrokRoutine.key, KEY));
  },

  /** When the platform bot was last woken (not tested), or null. The wake sweeper compares open requests against it. */
  async lastTriggeredAt(): Promise<Date | null> {
    const row = await this.find();
    return row?.lastTriggeredAt ?? null;
  },

  /**
   * Claims the right to wake the Grok Bot: succeeds (and stamps last_triggered_at) only when nothing woke it since
   * `notAfter`. One atomic statement, so two staff pressing at once, on two servers, still send one call.
   */
  async claimWake(now: Date, notAfter: Date): Promise<boolean> {
    const rows = await db
      .update(platformGrokRoutine)
      .set({ lastTriggeredAt: now })
      .where(sql`${platformGrokRoutine.key} = ${KEY} AND (${platformGrokRoutine.lastTriggeredAt} IS NULL OR ${platformGrokRoutine.lastTriggeredAt} <= ${notAfter.toISOString()}::timestamptz)`)
      .returning({ key: platformGrokRoutine.key });
    return rows.length > 0;
  },

};
