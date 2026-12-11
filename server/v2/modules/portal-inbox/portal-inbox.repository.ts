import { and, desc, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  branchMembers,
  chatConversations,
  clientTable,
  portalConversationState,
  portalMessages,
  user,
} from "@shared/schema";
import { db } from "../../config/database";
import { escapeLike } from "../../utils/escape-like";
import { notSuspendedOrBanned } from "../../utils/user-conditions";
import { chatRepository } from "../chat/chat.repository";
import { PORTAL_AUTOMATIC_SENDER } from "./portal-inbox.types";
import type {
  ConversationType,
  PortalBadgeRow,
  PortalConversationRow,
  PortalConversationStatus,
  PortalInboxListParams,
  PortalLastMessage,
  PortalLiveChatLink,
  PortalMessageRecord,
  PortalMessagesPage,
  PortalStaffMember,
  PortalStatePatch,
} from "./portal-inbox.types";

// Database access for the portal chats shown in the staff Inbox. The messages live in portal_messages (both directions);
// portal_conversation_state holds what the Inbox adds on top. A customer's org is the CLIENT's org (portal_messages has
// none), so EVERY query joins client_table and is scoped by org_id: another agency's client is never read or written.
// The conversation list is driven from portal_messages, so a client with messages but no state row still lists
// (open, unassigned, unread when the last message is theirs).

const state = portalConversationState;

const toDate = (value: Date | string): Date => (value instanceof Date ? value : new Date(value));
const toDateOrNull = (value: Date | string | null | undefined): Date | null => (value == null ? null : toDate(value));
const toType = (value: string | null): ConversationType | null => (value === "sales" || value === "admin" ? value : null);
const toStatus = (value: string | null): PortalConversationStatus | null => (value === "open" || value === "done" ? value : null);

function displayName(u: { firstName: string | null; lastName: string | null; name: string | null }): string | null {
  return [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.name || null;
}

// A message without a time (legacy rows; created_at is nullable) sorts as the OLDEST, never as 1970 at the top.
const messageTimeSql = sql`coalesce(${portalMessages.createdAt}, 'epoch'::timestamptz)`;

/** One row per client with portal messages in this org: when, who spoke last, and how many customer messages are unread. */
function conversationAggregate(orgId: string, clientId?: string) {
  const scope: SQL[] = [eq(clientTable.orgId, orgId), isNull(clientTable.deletedAt)];
  if (clientId) scope.push(eq(portalMessages.clientId, clientId));
  return db
    .select({
      clientId: portalMessages.clientId,
      firstMessageAt: sql<Date>`min(${messageTimeSql})`.mapWith(portalMessages.createdAt).as("first_message_at"),
      lastMessageAt: sql<Date>`max(${messageTimeSql})`.mapWith(portalMessages.createdAt).as("last_message_at"),
      lastCustomerAt: sql<Date | null>`max(${messageTimeSql}) filter (where ${portalMessages.sender} = 'client')`
        .mapWith(portalMessages.createdAt)
        .as("last_customer_at"),
      lastAgentAt: sql<Date | null>`max(${messageTimeSql}) filter (where ${portalMessages.sender} = 'agent' and not (${portalMessages.agentId} is null and ${portalMessages.agentName} = ${PORTAL_AUTOMATIC_SENDER}))`
        .mapWith(portalMessages.createdAt)
        .as("last_agent_at"),
      unreadCount: sql<number>`count(*) filter (where ${portalMessages.sender} = 'client' and (${state.staffLastReadAt} is null or ${messageTimeSql} > ${state.staffLastReadAt}))`
        .mapWith(Number)
        .as("unread_count"),
    })
    .from(portalMessages)
    .innerJoin(clientTable, eq(clientTable.id, portalMessages.clientId))
    .leftJoin(state, eq(state.clientId, portalMessages.clientId))
    .where(and(...scope))
    .groupBy(portalMessages.clientId, state.staffLastReadAt)
    .as("portal_conversation_agg");
}

type Aggregate = ReturnType<typeof conversationAggregate>;

const needsReplySql = (agg: Aggregate) =>
  sql`(${agg.lastCustomerAt} is not null and (${agg.lastAgentAt} is null or ${agg.lastCustomerAt} > ${agg.lastAgentAt}))`;

// ── Status predicates over the (possibly missing) state row ────────────────────────────────────────────────────────
// A conversation with NO state row reads as Done when the last message is the agent's (it is answered; this keeps every
// historical chat out of Open on rollout) and as Open when it is the customer's. Once a row exists its status rules.
const lastIsAgentSql = (agg: Aggregate) =>
  sql`(${agg.lastAgentAt} is not null and (${agg.lastCustomerAt} is null or ${agg.lastAgentAt} > ${agg.lastCustomerAt}))`;
const effectiveStatusSql = (agg: Aggregate) =>
  sql`coalesce(${state.status}, case when ${lastIsAgentSql(agg)} then 'done' else 'open' end)`;
const isDoneSql = (agg: Aggregate) => sql`${effectiveStatusSql(agg)} = 'done'`;
const isSnoozedSql = (agg: Aggregate, nowIso: string) =>
  sql`(${effectiveStatusSql(agg)} <> 'done' and ${state.snoozedUntil} > ${nowIso}::timestamptz)`;
const isOpenSql = (agg: Aggregate, nowIso: string) =>
  sql`(${effectiveStatusSql(agg)} <> 'done' and (${state.snoozedUntil} is null or ${state.snoozedUntil} <= ${nowIso}::timestamptz))`;

function selectRows(agg: Aggregate) {
  return db
    .select({
      clientId: clientTable.id,
      orgId: clientTable.orgId,
      firstName: clientTable.firstName,
      surname: clientTable.surename,
      phone: clientTable.phoneNumber,
      email: clientTable.email,
      firstMessageAt: agg.firstMessageAt,
      lastMessageAt: agg.lastMessageAt,
      lastCustomerAt: agg.lastCustomerAt,
      lastAgentAt: agg.lastAgentAt,
      unreadCount: agg.unreadCount,
      status: sql<string>`${effectiveStatusSql(agg)}`,
      snoozedUntil: state.snoozedUntil,
      assignedUserId: state.assignedUserId,
      assigneeFirstName: user.firstName,
      assigneeLastName: user.lastName,
      assigneeAccountName: user.name,
      conversationType: state.conversationType,
      staffLastReadAt: state.staffLastReadAt,
      stateUpdatedAt: state.updatedAt,
      // Every matching row (before LIMIT), so the list needs no second query for its total.
      total: sql<number>`count(*) over()`.mapWith(Number),
    })
    .from(clientTable)
    .innerJoin(agg, eq(agg.clientId, clientTable.id))
    .leftJoin(state, eq(state.clientId, clientTable.id))
    .leftJoin(user, eq(user.id, state.assignedUserId));
}

type RawRow = Awaited<ReturnType<ReturnType<typeof selectRows>["limit"]>>[number];

function toRow(r: RawRow): PortalConversationRow {
  return {
    clientId: r.clientId,
    orgId: r.orgId as string,
    firstName: r.firstName,
    surname: r.surname,
    phone: r.phone,
    email: r.email,
    firstMessageAt: toDate(r.firstMessageAt),
    lastMessageAt: toDate(r.lastMessageAt),
    lastCustomerAt: toDateOrNull(r.lastCustomerAt),
    lastAgentAt: toDateOrNull(r.lastAgentAt),
    unreadCount: Number(r.unreadCount) || 0,
    status: toStatus(r.status),
    snoozedUntil: toDateOrNull(r.snoozedUntil),
    assignedUserId: r.assignedUserId,
    assigneeName: r.assignedUserId
      ? displayName({ firstName: r.assigneeFirstName, lastName: r.assigneeLastName, name: r.assigneeAccountName }) ?? "Unknown"
      : null,
    conversationType: toType(r.conversationType),
    staffLastReadAt: toDateOrNull(r.staffLastReadAt),
    stateUpdatedAt: toDateOrNull(r.stateUpdatedAt),
  };
}

function assignedToCondition(filter: string, userId: string | null): SQL | undefined {
  if (filter === "unassigned") return isNull(state.assignedUserId);
  if (filter === "me") return userId ? eq(state.assignedUserId, userId) : sql`false`;
  if (filter === "me_and_unassigned") return userId ? or(isNull(state.assignedUserId), eq(state.assignedUserId, userId)) : isNull(state.assignedUserId);
  return eq(state.assignedUserId, filter);
}

/** Every word must be in the full name; a literal match on the message text also counts. LIKE wildcards are escaped. */
function searchCondition(term: string): SQL | undefined {
  const trimmed = term.trim();
  if (!trimmed) return undefined;
  const fullName = sql`concat_ws(' ', ${clientTable.firstName}, ${clientTable.surename})`;
  const nameMatch = and(...trimmed.split(/\s+/).filter(Boolean).map((w) => sql`${fullName} ilike ${`%${escapeLike(w)}%`}`));
  const pm = alias(portalMessages, "pm_search");
  const textMatch = exists(
    db
      .select({ one: sql`1` })
      .from(pm)
      .where(and(eq(pm.clientId, clientTable.id), sql`${pm.text} ilike ${`%${escapeLike(trimmed)}%`}`)),
  );
  return or(nameMatch, textMatch);
}

function listConditions(agg: Aggregate, orgId: string, params: PortalInboxListParams, userId: string | null, nowIso: string): SQL[] {
  const conds: Array<SQL | undefined> = [eq(clientTable.orgId, orgId), isNull(clientTable.deletedAt)];
  if (params.status === "done") conds.push(isDoneSql(agg));
  if (params.status === "snoozed") conds.push(isSnoozedSql(agg, nowIso));
  if (params.status === "open") conds.push(isOpenSql(agg, nowIso));
  if (params.assignedTo) conds.push(assignedToCondition(params.assignedTo, userId));
  if (params.unread) conds.push(sql`${agg.unreadCount} > 0`);
  if (params.search) conds.push(searchCondition(params.search));
  return conds.filter((c): c is SQL => c !== undefined);
}

/** The columns a patch writes, for a NEW row (`forUpdate` false) or for the update of an existing one. */
function stateColumns(patch: PortalStatePatch, forUpdate: boolean) {
  const now = sql`now()`;
  const claim = patch.assignedUserIdIfUnassigned;
  return {
    ...(patch.status !== undefined && { status: patch.status }),
    ...(patch.snoozedUntil !== undefined && { snoozedUntil: patch.snoozedUntil }),
    ...(patch.assignedUserId !== undefined && { assignedUserId: patch.assignedUserId, assignedAt: patch.assignedUserId ? now : null }),
    // Takes the user only when the existing row has nobody assigned at the moment of the write.
    ...(claim !== undefined && patch.assignedUserId === undefined && (forUpdate
      ? {
          assignedUserId: sql`coalesce(${state.assignedUserId}, ${claim})`,
          assignedAt: sql`case when ${state.assignedUserId} is null then now() else ${state.assignedAt} end`,
        }
      : { assignedUserId: claim, assignedAt: now })),
    ...(patch.conversationType !== undefined && { conversationType: patch.conversationType }),
    ...(patch.staffLastReadAt !== undefined && { staffLastReadAt: patch.staffLastReadAt === "now" ? now : patch.staffLastReadAt }),
  };
}

export const portalInboxRepository = {
  /** A page of the org's portal conversations, newest activity first, plus the total for the same filters. */
  async list(
    orgId: string,
    params: PortalInboxListParams,
    userId: string | null,
    now: Date,
  ): Promise<{ rows: PortalConversationRow[]; total: number }> {
    const nowIso = now.toISOString();
    const agg = conversationAggregate(orgId, params.clientId);
    const where = and(...listConditions(agg, orgId, params, userId, nowIso));
    const rows = await selectRows(agg)
      .where(where)
      .orderBy(desc(agg.lastMessageAt), desc(clientTable.id))
      .limit(params.pageSize)
      .offset((params.page - 1) * params.pageSize);
    if (rows.length > 0) return { rows: rows.map(toRow), total: Number(rows[0].total) || 0 };
    // A page past the end has no rows to carry the window total: count only then.
    if (params.page === 1) return { rows: [], total: 0 };
    const [counted] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(clientTable)
      .innerJoin(agg, eq(agg.clientId, clientTable.id))
      .leftJoin(state, eq(state.clientId, clientTable.id))
      .where(where);
    return { rows: [], total: counted?.total ?? 0 };
  },

  /** One conversation, only when the client belongs to this org AND has portal messages. */
  async findOne(orgId: string, clientId: string): Promise<PortalConversationRow | null> {
    const agg = conversationAggregate(orgId, clientId);
    const [row] = await selectRows(agg)
      .where(and(eq(clientTable.orgId, orgId), eq(clientTable.id, clientId), isNull(clientTable.deletedAt)))
      .limit(1);
    return row ? toRow(row) : null;
  },

  /** The newest message of each given client (one query, DISTINCT ON). */
  async findLastMessages(clientIds: string[]): Promise<Map<string, PortalLastMessage>> {
    const result = new Map<string, PortalLastMessage>();
    if (clientIds.length === 0) return result;
    const rows = await db.execute(sql`
      SELECT DISTINCT ON (client_id) client_id AS "clientId", sender, text, created_at AS "createdAt"
      FROM portal_messages
      WHERE client_id IN (${sql.join(clientIds.map((id) => sql`${id}`), sql`, `)})
      ORDER BY client_id, coalesce(created_at, 'epoch'::timestamptz) DESC, id DESC
    `);
    for (const r of rows.rows as Array<{ clientId: string; sender: string; text: string; createdAt: Date | string }>) {
      result.set(r.clientId, {
        clientId: r.clientId,
        sender: r.sender === "agent" ? "agent" : "client",
        text: r.text,
        createdAt: toDate(r.createdAt),
      });
    }
    return result;
  },

  /**
   * A page of one client's messages, newest first. `beforeId` is the id of the oldest message already loaded: only
   * strictly older messages (created_at, then id) come back. The caller has already proved the client is in its org.
   */
  async listMessages(clientId: string, limit: number, beforeId?: string): Promise<PortalMessagesPage> {
    const conds: SQL[] = [eq(portalMessages.clientId, clientId)];
    if (beforeId) {
      conds.push(
        sql`(${messageTimeSql}, ${portalMessages.id}) < (select coalesce(pm_c.created_at, 'epoch'::timestamptz), pm_c.id from portal_messages pm_c where pm_c.id = ${beforeId} and pm_c.client_id = ${clientId})`,
      );
    }
    const rows = await db
      .select({
        id: portalMessages.id,
        sender: portalMessages.sender,
        agentId: portalMessages.agentId,
        agentName: portalMessages.agentName,
        text: portalMessages.text,
        createdAt: portalMessages.createdAt,
      })
      .from(portalMessages)
      .where(and(...conds))
      .orderBy(sql`${messageTimeSql} desc`, desc(portalMessages.id))
      .limit(limit + 1);
    const page: PortalMessageRecord[] = rows.slice(0, limit).map((r) => ({
      id: r.id,
      sender: r.sender === "agent" ? "agent" : "client",
      agentId: r.agentId,
      agentName: r.agentName,
      text: r.text,
      // A legacy row with no time reads as the epoch, the same value it sorts by.
      createdAt: r.createdAt ? toDate(r.createdAt as Date | string) : new Date(0),
    }));
    return { rows: page, hasMore: rows.length > limit };
  },

  /** The staff reply, as the customer reads it. The single portal_messages row for a reply. */
  async insertAgentMessage(clientId: string, agentId: string | null, agentName: string, text: string): Promise<PortalMessageRecord> {
    const [row] = await db
      .insert(portalMessages)
      .values({ clientId, sender: "agent", agentId, agentName, text })
      .returning();
    return {
      id: row.id,
      sender: "agent",
      agentId: row.agentId,
      agentName: row.agentName,
      text: row.text,
      createdAt: toDate((row.createdAt ?? new Date()) as Date | string),
    };
  },

  /** Insert-or-update the state row (rows are created lazily). Only the fields in `patch` change. */
  async applyState(orgId: string, clientId: string, patch: PortalStatePatch): Promise<void> {
    const newStatus = patch.status === undefined && patch.statusIfNew ? { status: patch.statusIfNew } : {};
    await db
      .insert(state)
      .values({ orgId, clientId, ...stateColumns(patch, false), ...newStatus })
      .onConflictDoUpdate({ target: state.clientId, set: { ...stateColumns(patch, true), updatedAt: sql`now()` } });
  },

  async findClientOrgId(clientId: string): Promise<string | null> {
    const [row] = await db
      .select({ orgId: clientTable.orgId })
      .from(clientTable)
      .where(and(eq(clientTable.id, clientId), isNull(clientTable.deletedAt)))
      .limit(1);
    return row?.orgId ?? null;
  },

  /** An active (not suspended or banned) member of the org, for assignment. Null when they are not. */
  async findActiveOrgMember(orgId: string, userId: string): Promise<PortalStaffMember | null> {
    const inOrg = or(
      eq(user.orgId, orgId),
      exists(
        db
          .select({ one: sql`1` })
          .from(branchMembers)
          .where(and(eq(branchMembers.userId, user.id), eq(branchMembers.orgId, orgId), eq(branchMembers.isActive, true))),
      ),
    );
    const [row] = await db
      .select({ id: user.id, firstName: user.firstName, lastName: user.lastName, name: user.name })
      .from(user)
      .where(and(eq(user.id, userId), inOrg, notSuspendedOrBanned()))
      .limit(1);
    return row ? { id: row.id, name: displayName(row) ?? "Unknown" } : null;
  },

  // ── Badge counts ───────────────────────────────────────────────────────────────────────────────────────────────
  async badgeCounts(orgId: string, userId: string | null, now: Date): Promise<PortalBadgeRow> {
    const nowIso = now.toISOString();
    const agg = conversationAggregate(orgId);
    const open = isOpenSql(agg, nowIso);
    const mine = userId ? sql`${state.assignedUserId} = ${userId}` : sql`false`;
    const count = (cond: SQL) => sql<number>`count(*) filter (where ${cond})`.mapWith(Number);
    const [row] = await db
      .select({
        open: count(open),
        snoozed: count(isSnoozedSql(agg, nowIso)),
        unassigned: count(sql`${open} and ${state.assignedUserId} is null`),
        unanswered: count(sql`${open} and ${needsReplySql(agg)}`),
        unansweredMine: count(sql`${open} and ${needsReplySql(agg)} and ${mine}`),
        unread: count(sql`${open} and ${agg.unreadCount} > 0`),
        unreadMine: count(sql`${open} and ${agg.unreadCount} > 0 and ${mine}`),
      })
      .from(clientTable)
      .innerJoin(agg, eq(agg.clientId, clientTable.id))
      .leftJoin(state, eq(state.clientId, clientTable.id))
      .where(and(eq(clientTable.orgId, orgId), isNull(clientTable.deletedAt)));
    return row ?? { open: 0, snoozed: 0, unassigned: 0, unanswered: 0, unansweredMine: 0, unread: 0, unreadMine: 0 };
  },

  // ── Live Chat (the staff chat that also holds each portal chat) ────────────────────────────────────────────────
  async findLiveChatConversationId(clientId: string): Promise<string | null> {
    const [row] = await db
      .select({ id: chatConversations.id })
      .from(chatConversations)
      .where(eq(chatConversations.portalClientId, clientId))
      .limit(1);
    return row?.id ?? null;
  },

  /** The portal client (and its org) a Live Chat conversation belongs to; null for any other chat. */
  async findPortalClientForLiveChat(chatConversationId: string): Promise<PortalLiveChatLink | null> {
    const [row] = await db
      .select({ clientId: chatConversations.portalClientId, orgId: clientTable.orgId })
      .from(chatConversations)
      .innerJoin(clientTable, eq(clientTable.id, chatConversations.portalClientId))
      .where(eq(chatConversations.id, chatConversationId))
      .limit(1);
    return row?.clientId && row.orgId ? { clientId: row.clientId, orgId: row.orgId } : null;
  },

  /** Copies a staff reply into the Live Chat thread (a chat_messages row only: NO portal_messages row). */
  async insertLiveChatMessage(chatConversationId: string, senderId: string, content: string): Promise<void> {
    // The chat repository owns writes to the chat tables (it also bumps the thread's updated_at).
    await chatRepository.createMessage({ conversationId: chatConversationId, senderId, content });
  },
};
