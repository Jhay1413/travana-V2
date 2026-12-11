import { and, asc, desc, eq, gte, isNull } from "drizzle-orm";
import { db } from "../../../config/database";
import { autoMessageSends, branches, clientTable, portalMessages } from "@shared/schema";
import { isUndefinedTable } from "../auto-messages.repository";
import { OUT_OF_HOURS_PURPOSE, OUT_OF_HOURS_SUBJECT, type BranchScheduleRow, type ClientForOutOfHours } from "./out-of-hours.types";

// Repository: database access for the out-of-hours reply. Every read is scoped by the agency (org_id /
// organization_id); a client of another agency is never returned.

export type LedgerResult = "won" | "lost" | "unavailable";

export const outOfHoursRepository = {
  /** The client, only when they belong to this agency and are not deleted. */
  async findClient(orgId: string, clientId: string): Promise<ClientForOutOfHours | null> {
    const [row] = await db
      .select({
        id: clientTable.id,
        orgId: clientTable.orgId,
        firstName: clientTable.firstName,
        surename: clientTable.surename,
        email: clientTable.email,
        phoneNumber: clientTable.phoneNumber,
        smsOptIn: clientTable.smsOptIn,
        branchId: clientTable.branchId,
        createdBy: clientTable.createdBy,
        aiReplyEnabled: clientTable.aiReplyEnabled,
      })
      .from(clientTable)
      .where(and(eq(clientTable.id, clientId), eq(clientTable.orgId, orgId), isNull(clientTable.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  /** A client by id with no agency given (the portal knows only the client); the caller reads the agency from the row. */
  async findClientAnyOrg(clientId: string): Promise<ClientForOutOfHours | null> {
    const [row] = await db
      .select({
        id: clientTable.id,
        orgId: clientTable.orgId,
        firstName: clientTable.firstName,
        surename: clientTable.surename,
        email: clientTable.email,
        phoneNumber: clientTable.phoneNumber,
        smsOptIn: clientTable.smsOptIn,
        branchId: clientTable.branchId,
        createdBy: clientTable.createdBy,
        aiReplyEnabled: clientTable.aiReplyEnabled,
      })
      .from(clientTable)
      .where(and(eq(clientTable.id, clientId), isNull(clientTable.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  /** One branch of this agency, by id (opening hours + bank holiday rule). */
  async findBranch(orgId: string, branchId: string): Promise<BranchScheduleRow | null> {
    const [row] = await db
      .select({
        id: branches.id,
        isDefault: branches.isDefault,
        branchType: branches.branchType,
        openingHours: branches.openingHours,
        bankHolidaysOpen: branches.bankHolidaysOpen,
      })
      .from(branches)
      .where(and(eq(branches.id, branchId), eq(branches.organizationId, orgId)))
      .limit(1);
    return row ?? null;
  },

  /** The agency's active shop branches, default first. */
  async listShopBranches(orgId: string): Promise<BranchScheduleRow[]> {
    return db
      .select({
        id: branches.id,
        isDefault: branches.isDefault,
        branchType: branches.branchType,
        openingHours: branches.openingHours,
        bankHolidaysOpen: branches.bankHolidaysOpen,
      })
      .from(branches)
      .where(and(eq(branches.organizationId, orgId), eq(branches.isActive, true), eq(branches.branchType, "shop")))
      .orderBy(desc(branches.isDefault), asc(branches.createdAt));
  },

  /**
   * The lock. Inserts the ledger row for (agency, out_of_hours, conversation, closed period); the unique constraint lets
   * exactly one of several simultaneous inserts win. "lost" = the row already existed. "unavailable" = the table is not in
   * the database yet (nothing may be sent).
   */
  async claimPeriod(input: { orgId: string; conversationId: string; periodKey: string }): Promise<LedgerResult> {
    try {
      const rows = await db
        .insert(autoMessageSends)
        .values({ orgId: input.orgId, purpose: OUT_OF_HOURS_PURPOSE, subjectType: OUT_OF_HOURS_SUBJECT, subjectId: input.conversationId, periodKey: input.periodKey })
        .onConflictDoNothing()
        .returning({ id: autoMessageSends.id });
      return rows.length > 0 ? "won" : "lost";
    } catch (err) {
      if (isUndefinedTable(err)) return "unavailable";
      throw err;
    }
  },

  /** Has a staff member answered this customer in the portal since `since`? (portal_messages rows with sender "agent".) */
  async hasPortalAgentMessageSince(clientId: string, since: Date): Promise<boolean> {
    const [row] = await db
      .select({ id: portalMessages.id })
      .from(portalMessages)
      .where(and(eq(portalMessages.clientId, clientId), eq(portalMessages.sender, "agent"), gte(portalMessages.createdAt, since)))
      .limit(1);
    return Boolean(row);
  },
};
