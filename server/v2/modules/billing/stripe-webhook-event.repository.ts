import { and, asc, eq, gt, lt, or } from "drizzle-orm";
import { db } from "../../config/database";
import { stripeWebhookEvent, type InsertStripeWebhookEventRow } from "@shared/schema";

export type NewWebhookEvent = Pick<InsertStripeWebhookEventRow, "id" | "type" | "payload"> & { orgId?: string | null };
export type RetryableWebhookEvent = Pick<InsertStripeWebhookEventRow, "id" | "type" | "payload">;

/** A claim that has not finished after this long is taken to belong to a crashed worker and may be claimed again. */
export const STALE_CLAIM_MS = 5 * 60 * 1000;

export const stripeWebhookEventRepository = {
  /**
   * Takes the right to handle an event, atomically. True when this caller now owns it: the event is new, OR its earlier
   * attempt failed, OR an earlier claim has been in flight for over STALE_CLAIM_MS (a crashed worker). False for an event
   * that is processed, ignored or being handled right now (a duplicate delivery).
   */
  async claim(event: NewWebhookEvent, now: Date = new Date()): Promise<boolean> {
    const inserted = await db
      .insert(stripeWebhookEvent)
      .values({ id: event.id, type: event.type, orgId: event.orgId ?? null, payload: event.payload, receivedAt: now })
      .onConflictDoNothing({ target: stripeWebhookEvent.id })
      .returning({ id: stripeWebhookEvent.id });
    if (inserted.length > 0) return true;

    const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS);
    const reclaimed = await db
      .update(stripeWebhookEvent)
      .set({ status: "received", receivedAt: now, processedAt: null, error: null })
      .where(
        and(
          eq(stripeWebhookEvent.id, event.id),
          or(eq(stripeWebhookEvent.status, "failed"), and(eq(stripeWebhookEvent.status, "received"), lt(stripeWebhookEvent.receivedAt, staleBefore))),
        ),
      )
      .returning({ id: stripeWebhookEvent.id });
    return reclaimed.length > 0;
  },

  /**
   * Events worth handling again: failed ones, and ones left "received" for over STALE_CLAIM_MS (a crashed worker). Only the
   * last `withinMs` are looked at (Stripe itself stops redelivering after about three days), oldest first.
   */
  async listRetryable(now: Date, withinMs: number, limit: number): Promise<RetryableWebhookEvent[]> {
    const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS);
    const notOlderThan = new Date(now.getTime() - withinMs);
    return db
      .select({ id: stripeWebhookEvent.id, type: stripeWebhookEvent.type, payload: stripeWebhookEvent.payload })
      .from(stripeWebhookEvent)
      .where(
        and(
          gt(stripeWebhookEvent.receivedAt, notOlderThan),
          or(eq(stripeWebhookEvent.status, "failed"), and(eq(stripeWebhookEvent.status, "received"), lt(stripeWebhookEvent.receivedAt, staleBefore))),
        ),
      )
      .orderBy(asc(stripeWebhookEvent.receivedAt))
      .limit(limit);
  },

  async markProcessed(id: string, orgId: string | null): Promise<void> {
    await db.update(stripeWebhookEvent).set({ status: "processed", processedAt: new Date(), orgId, error: null }).where(eq(stripeWebhookEvent.id, id));
  },

  async markIgnored(id: string, reason: string, orgId: string | null = null): Promise<void> {
    await db.update(stripeWebhookEvent).set({ status: "ignored", processedAt: new Date(), orgId, error: reason }).where(eq(stripeWebhookEvent.id, id));
  },

  async markFailed(id: string, error: string, orgId: string | null = null): Promise<void> {
    await db.update(stripeWebhookEvent).set({ status: "failed", processedAt: new Date(), orgId, error: error.slice(0, 1000) }).where(eq(stripeWebhookEvent.id, id));
  },
};
