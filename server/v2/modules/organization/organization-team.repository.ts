import { db } from '../../config/database';
import { branches, branchMembers, hrLeavesTable, hrRecordsTable, user, userOrgRoles } from '@shared/schema';
import { and, asc, eq, exists, gte, inArray, isNull, sql } from 'drizzle-orm';
import { REMOVED_REASON_PREFIX } from '../../utils/removed-user';

export interface TeamMemberActivityRow {
  userId:       string;
  lastActiveAt: Date | null;
}

/** One (active shop, active membership, person) row; person columns are null when the shop has nobody eligible. */
export interface ShopStaffRow {
  branchId:   string;
  branchName: string;
  userId:     string | null;
  firstName:  string | null;
  lastName:   string | null;
  name:       string | null;
  /** The role carried by the branch_members row. */
  memberRole: string | null;
}

export interface UserRoleRow {
  userId: string;
  role:   string;
}

/** Approved leave span; both bounds inclusive YYYY-MM-DD (date columns). */
export interface ApprovedLeaveRow {
  userId:   string;
  fromDate: string;
  toDate:   string;
}

export interface UserNameRow {
  id:        string;
  firstName: string | null;
  lastName:  string | null;
  name:      string | null;
}

export interface BranchNameRow {
  id:   string;
  name: string;
}

export const organizationTeamRepository = {
  /**
   * The people the team list shows (accepted, not removed; suspended included), with their
   * last-seen stamp. `branchId` limits it to people holding a membership in that shop.
   */
  async listVisibleMembers(orgId: string, branchId: string | null): Promise<TeamMemberActivityRow[]> {
    const conds = [
      eq(user.orgId, orgId),
      isNull(user.inviteToken),
      sql`NOT (${user.banned} IS TRUE AND ${user.banReason} LIKE ${REMOVED_REASON_PREFIX + '%'})`,
    ];
    if (branchId) {
      conds.push(
        exists(
          db.select({ one: sql`1` }).from(branchMembers).where(
            and(eq(branchMembers.userId, user.id), eq(branchMembers.branchId, branchId), eq(branchMembers.orgId, orgId)),
          ),
        ),
      );
    }
    return db
      .select({ userId: user.id, lastActiveAt: user.lastActiveAt })
      .from(user)
      .where(and(...conds));
  },

  /**
   * Every active shop (name order) joined to its ACTIVE memberships of accepted, non-banned
   * people. Shops with nobody eligible come back once with null person columns.
   */
  async listShopStaff(orgId: string): Promise<ShopStaffRow[]> {
    return db
      .select({
        branchId:   branches.id,
        branchName: branches.name,
        userId:     user.id,
        firstName:  user.firstName,
        lastName:   user.lastName,
        name:       user.name,
        memberRole: branchMembers.orgRole,
      })
      .from(branches)
      .leftJoin(branchMembers, and(
        eq(branchMembers.branchId, branches.id),
        eq(branchMembers.orgId, orgId),
        eq(branchMembers.isActive, true),
      ))
      .leftJoin(user, and(
        eq(user.id, branchMembers.userId),
        isNull(user.inviteToken),
        sql`${user.banned} IS NOT TRUE`,
      ))
      .where(and(
        eq(branches.organizationId, orgId),
        eq(branches.branchType, 'shop'),
        eq(branches.isActive, true),
      ))
      .orderBy(asc(branches.name), asc(branches.id));
  },

  /** Role-junction rows for the org (a person can hold several roles). */
  async listRoles(orgId: string): Promise<UserRoleRow[]> {
    return db
      .select({ userId: userOrgRoles.userId, role: userOrgRoles.role })
      .from(userOrgRoles)
      .where(eq(userOrgRoles.orgId, orgId));
  },

  /** Approved leaves in the org that have not ended before `fromDate` (YYYY-MM-DD). */
  async listApprovedLeavesEndingOnOrAfter(orgId: string, fromDate: string): Promise<ApprovedLeaveRow[]> {
    return db
      .select({
        userId:   hrRecordsTable.userId,
        fromDate: hrLeavesTable.fromDate,
        toDate:   hrLeavesTable.toDate,
      })
      .from(hrLeavesTable)
      .innerJoin(hrRecordsTable, eq(hrRecordsTable.id, hrLeavesTable.hrRecordId))
      .where(and(
        eq(hrRecordsTable.orgId, orgId),
        eq(hrLeavesTable.status, 'Approved'),
        gte(hrLeavesTable.toDate, fromDate),
      ));
  },

  async findUserNames(ids: string[]): Promise<UserNameRow[]> {
    if (ids.length === 0) return [];
    return db
      .select({ id: user.id, firstName: user.firstName, lastName: user.lastName, name: user.name })
      .from(user)
      .where(inArray(user.id, ids));
  },

  async findBranchNames(orgId: string, ids: string[]): Promise<BranchNameRow[]> {
    if (ids.length === 0) return [];
    return db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .where(and(eq(branches.organizationId, orgId), inArray(branches.id, ids)));
  },
};
