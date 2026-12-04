import { db } from "../../config/database";
import {
  clientTable,
  clientMergeLog,
  clientPassenger,
  transaction,
  notes,
  task,
  tickets,
  clientFiles,
  smsMessagesTable,
  portalMessages,
  portalConversationState,
  wallet_transaction,
  referral,
  referral_payout,
  referral_withdrawal,
  pushSubscriptions,
  webauthnCredentials,
  clientTags,
  portalLoginTokens,
  type NeonClient as Client,
  type InsertClientTable as InsertClient,
} from "@shared/schema";
import { eq, desc, and, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Scope } from "../../utils/scope";
import { buildPartitionCond } from "../../utils/scope-conditions";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function buildScopeWhere(scope: Scope): SQL | undefined {
  if (scope.orgRole === "platform_admin") return undefined;

  const conds: SQL[] = [eq(clientTable.orgId, scope.orgId)];
  if (scope.orgRole === "branch_manager" && scope.branchId) {
    conds.push(eq(clientTable.branchId, scope.branchId));
  }
  if ((scope.orgRole === "agent" || scope.orgRole === "homeworker") && scope.userId) {
    conds.push(eq(clientTable.createdBy, scope.userId));
  }
  const partition = buildPartitionCond(scope, clientTable.branchId, clientTable.createdBy);
  if (partition) conds.push(partition);
  return and(...conds);
}

export const clientRepository = {
  /** Soft-deleted clients read as not found. Use findByIdIncludingDeleted to see them. */
  async findById(id: string, scope: Scope): Promise<Client | undefined> {
    const scopeWhere = buildScopeWhere(scope);
    const base = and(eq(clientTable.id, id), isNull(clientTable.deletedAt));
    const where = scopeWhere ? and(base, scopeWhere) : base;
    const [result] = await db.select().from(clientTable).where(where).limit(1);
    return result;
  },

  async findByIdIncludingDeleted(id: string, scope: Scope): Promise<Client | undefined> {
    const scopeWhere = buildScopeWhere(scope);
    const where = scopeWhere ? and(eq(clientTable.id, id), scopeWhere) : eq(clientTable.id, id);
    const [result] = await db.select().from(clientTable).where(where).limit(1);
    return result;
  },

  async findAll(scope: Scope, opts?: { includeMerged?: boolean }): Promise<Client[]> {
    const scopeWhere = buildScopeWhere(scope);
    const conds: SQL[] = [isNull(clientTable.deletedAt)];
    if (scopeWhere) conds.push(scopeWhere);
    if (!opts?.includeMerged) conds.push(eq(clientTable.status, "active"));
    const where = conds.length ? and(...conds) : undefined;
    const query = db.select().from(clientTable);
    const rows = where
      ? await query.where(where).orderBy(desc(clientTable.createdAt))
      : await query.orderBy(desc(clientTable.createdAt));
    return rows;
  },

  async create(client: InsertClient, scope: Scope): Promise<Client> {
    const values: InsertClient = {
      ...client,
      orgId: scope.orgId || (client as any).orgId || null,
      branchId: scope.branchId ?? (client as any).branchId ?? null,
      createdBy: scope.userId ?? (client as any).createdBy ?? null,
    } as InsertClient;
    const [result] = await db.insert(clientTable).values(values).returning();
    return result;
  },

  async update(id: string, client: Partial<InsertClient>, scope: Scope): Promise<Client | undefined> {
    const scopeWhere = buildScopeWhere(scope);
    const base = and(eq(clientTable.id, id), isNull(clientTable.deletedAt));
    const where = scopeWhere ? and(base, scopeWhere) : base;
    const [result] = await db.update(clientTable).set(client).where(where).returning();
    return result;
  },

  /**
   * Soft delete: stamps deleted_at/deleted_by on a not-yet-deleted client inside the
   * caller's scope. Returns false when nothing matched. Clients are never hard-deleted.
   */
  async softDelete(id: string, scope: Scope, actorId: string | null): Promise<boolean> {
    const scopeWhere = buildScopeWhere(scope);
    const base = and(eq(clientTable.id, id), isNull(clientTable.deletedAt));
    const where = scopeWhere ? and(base, scopeWhere) : base;
    const result = await db
      .update(clientTable)
      .set({ deletedAt: new Date(), deletedBy: actorId })
      .where(where)
      .returning({ id: clientTable.id });
    return result.length > 0;
  },

  /**
   * Atomically reassign every record owned by `source` to `target`, back-fill the
   * target's blank profile fields from the source, then soft-archive the source
   * (status='merged', mergedIntoId=target) and write an audit-log row.
   *
   * All "deals" (enquiries/quotes/bookings) and their children move via the single
   * transaction.client_id reassignment. Returns the updated target client.
   */
  async mergeAtomic(source: Client, target: Client, actorId: string | null): Promise<Client> {
    const sourceId = source.id;
    const targetId = target.id;

    return db.transaction(async (tx) => {
      const counts: Record<string, number> = {};
      const moveCount = (rows: { id: unknown }[]) => rows.length;

      // --- Deals + direct activity/comms (deals cascade via transaction.client_id) ---
      counts.transactions = moveCount(
        await tx.update(transaction).set({ client_id: targetId })
          .where(eq(transaction.client_id, sourceId)).returning({ id: transaction.id }),
      );
      counts.notes = moveCount(
        await tx.update(notes).set({ client_id: targetId })
          .where(eq(notes.client_id, sourceId)).returning({ id: notes.id }),
      );
      counts.tasks = moveCount(
        await tx.update(task).set({ client_id: targetId })
          .where(eq(task.client_id, sourceId)).returning({ id: task.id }),
      );
      counts.tickets = moveCount(
        await tx.update(tickets).set({ clientId: targetId })
          .where(eq(tickets.clientId, sourceId)).returning({ id: tickets.id }),
      );
      counts.files = moveCount(
        await tx.update(clientFiles).set({ clientId: targetId })
          .where(eq(clientFiles.clientId, sourceId)).returning({ id: clientFiles.id }),
      );
      counts.sms = moveCount(
        await tx.update(smsMessagesTable).set({ clientId: targetId })
          .where(eq(smsMessagesTable.clientId, sourceId)).returning({ id: smsMessagesTable.id }),
      );
      counts.portalMessages = moveCount(
        await tx.update(portalMessages).set({ clientId: targetId })
          .where(eq(portalMessages.clientId, sourceId)).returning({ id: portalMessages.id }),
      );
      // The Inbox state of the portal chat (one row per client, unique client_id). Both threads are now ONE thread, so
      // the surviving row must not hide an unanswered message: it is Open (snooze cleared) if either row was open or the
      // merged thread's last message is the customer's, and Done only when both were done and staff spoke last. Read time
      // is the earlier of the two (never read if either never was). Assignment and type: the survivor's, else the other's.
      // The source row is deleted FIRST and the survivor's row is then upserted, so a state write racing in for the
      // target cannot trip the unique client_id constraint and abort the whole merge.
      const [sourceChat] = await tx.select().from(portalConversationState)
        .where(eq(portalConversationState.clientId, sourceId)).limit(1);
      const [targetChat] = await tx.select().from(portalConversationState)
        .where(eq(portalConversationState.clientId, targetId)).limit(1);
      const chatOrgId = target.orgId ?? targetChat?.orgId ?? sourceChat?.orgId ?? null;
      if ((sourceChat || targetChat) && chatOrgId) {
        const [lastMessage] = await tx.select({ sender: portalMessages.sender }).from(portalMessages)
          .where(eq(portalMessages.clientId, targetId))
          .orderBy(desc(sql`coalesce(${portalMessages.createdAt}, 'epoch'::timestamptz)`), desc(portalMessages.id))
          .limit(1);
        const wasOpen = [sourceChat, targetChat].some((row) => row && row.status !== "done");
        const open = wasOpen || lastMessage?.sender === "client";
        const readTimes = sourceChat?.staffLastReadAt && targetChat?.staffLastReadAt
          ? [sourceChat.staffLastReadAt, targetChat.staffLastReadAt]
          : null;
        const assignee = targetChat?.assignedUserId ? targetChat : sourceChat?.assignedUserId ? sourceChat : null;
        const merged = {
          orgId: chatOrgId,
          status: open ? "open" : "done",
          snoozedUntil: null,
          assignedUserId: assignee?.assignedUserId ?? null,
          assignedAt: assignee?.assignedAt ?? null,
          conversationType: targetChat?.conversationType ?? sourceChat?.conversationType ?? null,
          staffLastReadAt: readTimes ? new Date(Math.min(...readTimes.map((d) => d.getTime()))) : null,
          updatedAt: new Date(),
        };
        if (sourceChat) {
          await tx.delete(portalConversationState).where(eq(portalConversationState.id, sourceChat.id));
        }
        await tx.insert(portalConversationState)
          .values({ clientId: targetId, ...merged })
          .onConflictDoUpdate({ target: portalConversationState.clientId, set: merged });
        counts.portalConversationState = 1;
      }

      // --- Wallet (balance is ledger-derived, so reassigning entries merges balances) ---
      counts.walletTransactions = moveCount(
        await tx.update(wallet_transaction).set({ client_id: targetId })
          .where(eq(wallet_transaction.client_id, sourceId)).returning({ id: wallet_transaction.id }),
      );
      counts.referralPayouts = moveCount(
        await tx.update(referral_payout).set({ client_id: targetId })
          .where(eq(referral_payout.client_id, sourceId)).returning({ id: referral_payout.id }),
      );
      counts.referralWithdrawals = moveCount(
        await tx.update(referral_withdrawal).set({ client_id: targetId })
          .where(eq(referral_withdrawal.client_id, sourceId)).returning({ id: referral_withdrawal.id }),
      );

      // --- Referrals: both directions, then drop any self-referral the merge created ---
      counts.referralsAsReferrer = moveCount(
        await tx.update(referral).set({ referrerClientId: targetId })
          .where(eq(referral.referrerClientId, sourceId)).returning({ id: referral.id }),
      );
      counts.referralsAsReferred = moveCount(
        await tx.update(referral).set({ referredClientId: targetId })
          .where(eq(referral.referredClientId, sourceId)).returning({ id: referral.id }),
      );
      await tx.delete(referral)
        .where(and(eq(referral.referrerClientId, targetId), eq(referral.referredClientId, targetId)));

      // Other clients who were referred BY the source now point at the target.
      counts.referredByPointers = moveCount(
        await tx.update(clientTable).set({ referredByClientId: targetId })
          .where(eq(clientTable.referredByClientId, sourceId)).returning({ id: clientTable.id }),
      );

      // --- Portal credentials / devices ---
      counts.pushSubscriptions = moveCount(
        await tx.update(pushSubscriptions).set({ clientId: targetId })
          .where(eq(pushSubscriptions.clientId, sourceId)).returning({ id: pushSubscriptions.id }),
      );
      counts.webauthnCredentials = moveCount(
        await tx.update(webauthnCredentials).set({ clientId: targetId })
          .where(eq(webauthnCredentials.clientId, sourceId)).returning({ id: webauthnCredentials.id }),
      );
      // Ephemeral single-use SMS login codes — discard the source's rather than move.
      counts.portalLoginTokensDeleted = moveCount(
        await tx.delete(portalLoginTokens)
          .where(eq(portalLoginTokens.clientId, sourceId)).returning({ id: portalLoginTokens.id }),
      );

      // --- Tags: dedup against the target first (unique(clientId, tagId)) ---
      const targetTagRows = await tx.select({ tagId: clientTags.tagId })
        .from(clientTags).where(eq(clientTags.clientId, targetId));
      const targetTagIds = targetTagRows.map((r) => r.tagId);
      if (targetTagIds.length) {
        counts.duplicateTagsDropped = moveCount(
          await tx.delete(clientTags)
            .where(and(eq(clientTags.clientId, sourceId), inArray(clientTags.tagId, targetTagIds)))
            .returning({ id: clientTags.id }),
        );
      }
      counts.tags = moveCount(
        await tx.update(clientTags).set({ clientId: targetId })
          .where(eq(clientTags.clientId, sourceId)).returning({ id: clientTags.id }),
      );

      // --- Saved passengers: non-lead rows move across; the source's lead row moves as the
      // lead if the target has none, otherwise it becomes a normal passenger built from the
      // source client's own details (so the one-lead-per-client unique index never conflicts).
      counts.passengers = moveCount(
        await tx.update(clientPassenger).set({ clientId: targetId })
          .where(and(eq(clientPassenger.clientId, sourceId), eq(clientPassenger.isLead, false)))
          .returning({ id: clientPassenger.id }),
      );
      const [sourceLead] = await tx.select({ id: clientPassenger.id }).from(clientPassenger)
        .where(and(eq(clientPassenger.clientId, sourceId), eq(clientPassenger.isLead, true))).limit(1);
      if (sourceLead) {
        const [targetLead] = await tx.select({ id: clientPassenger.id }).from(clientPassenger)
          .where(and(eq(clientPassenger.clientId, targetId), eq(clientPassenger.isLead, true))).limit(1);
        if (!targetLead) {
          await tx.update(clientPassenger).set({ clientId: targetId, updatedAt: new Date() })
            .where(eq(clientPassenger.id, sourceLead.id));
        } else {
          await tx.update(clientPassenger).set({
            clientId: targetId,
            isLead: false,
            title: source.title ?? null,
            firstName: source.firstName,
            surname: source.surename,
            dateOfBirth: source.DOB ?? null,
            updatedAt: new Date(),
          }).where(eq(clientPassenger.id, sourceLead.id));
        }
        counts.passengers += 1;
      }

      // --- Back-fill blank target profile fields from the source (target wins) ---
      const backfill: Partial<InsertClient> = {};
      const pick = <K extends keyof Client>(key: K) => {
        const t = target[key];
        const s = source[key];
        if ((t === null || t === undefined || t === "") && s !== null && s !== undefined && s !== "") {
          (backfill as Record<string, unknown>)[key as string] = s;
        }
      };
      (
        [
          "title", "DOB", "email", "emailIsAllowed", "VMB", "VMBfirstAccess",
          "mailAllowed", "houseNumber", "city", "street", "country", "post_code",
          "avatarUrl", "badge", "vipTier", "vipEnrolledAt", "portalPin",
        ] as (keyof Client)[]
      ).forEach(pick);

      // Recompute the target's referral count from the (now-merged) referral rows.
      const [{ cnt }] = await tx.select({ cnt: sql<number>`cast(count(*) as int)` })
        .from(referral).where(eq(referral.referrerClientId, targetId));
      (backfill as Record<string, unknown>).totalReferrals = cnt;

      const [updatedTarget] = await tx.update(clientTable)
        .set(backfill).where(eq(clientTable.id, targetId)).returning();

      // --- Soft-archive the source ---
      await tx.update(clientTable).set({
        status: "merged",
        mergedIntoId: targetId,
        mergedAt: new Date(),
        mergedBy: actorId,
      }).where(eq(clientTable.id, sourceId));

      // --- Audit ---
      await tx.insert(clientMergeLog).values({
        sourceClientId: sourceId,
        targetClientId: targetId,
        mergedBy: actorId,
        orgId: target.orgId ?? null,
        branchId: target.branchId ?? null,
        counts,
      });

      return updatedTarget;
    });
  },
};
