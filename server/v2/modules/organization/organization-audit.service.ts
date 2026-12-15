import type { RequestActor } from '../../utils/request-actor';
import { platformAdminAuditRepository, type OrgAuditHistoryRow } from '../platform-admin/platform-admin-audit.repository';
import { activityActionLabel } from '@shared/activity-log/activity-log.contract';
import { activityLogService, maskEmail } from '../activity-log/activity-log.service';

export type OrgAuditAction =
  | 'member.role.change'
  | 'member.suspend'
  | 'member.reactivate'
  | 'member.remove'
  | 'member.branch.assign'
  | 'member.branch.unassign'
  | 'member.profile.update'
  | 'invite.send'
  | 'invite.resend'
  | 'invite.revoke'
  | 'homeworker.share.change'
  | 'homeworker.archive'
  | 'targets.business.set'
  | 'targets.shop.set'
  | 'targets.agent.set'
  | 'targets.homeworker.self'
  | 'targets.homeworker.override'
  | 'targets.homeworker.revert'
  | 'targets.bookings.set'
  | 'targets.breakeven.set';

/** Action prefixes shown in the Teams page change log (homeworker.statement.* is deliberately left out: not a team change). */
export const TEAM_HISTORY_PREFIXES = ['member.', 'invite.', 'user.role.', 'homeworker.share.', 'homeworker.archive'] as const;

export interface OrgAuditEntry {
  actor:         RequestActor;
  action:        OrgAuditAction;
  orgId:         string;
  targetUserId?: string | null;
  metadata?:     Record<string, unknown>;
}

export const organizationAuditService = {
  /**
   * Writes an admin_audit_log row. The change it describes is already committed,
   * so a failed audit write is logged and swallowed rather than undoing the action.
   */
  async record(entry: OrgAuditEntry): Promise<void> {
    try {
      await platformAdminAuditRepository.create({
        actorUserId:  entry.actor.userId,
        action:       entry.action,
        targetOrgId:  entry.orgId || null,
        targetUserId: entry.targetUserId ?? null,
        metadata:     { ...(entry.metadata ?? {}), ...(entry.actor.impersonating ? { impersonating: true } : {}) },
        ipAddress:    entry.actor.ipAddress,
        userAgent:    entry.actor.userAgent,
      });
    } catch (err) {
      console.error('[organization-audit] audit write failed:', err);
    }
    // Activity log mirror (the agency's own audit page). Fire-and-forget; a typed email is masked, never stored whole.
    const { email, ...rest } = entry.metadata ?? {};
    activityLogService.record(
      { orgId: entry.orgId || null, userId: entry.actor.userId, impersonating: entry.actor.impersonating, ipAddress: entry.actor.ipAddress, userAgent: entry.actor.userAgent },
      {
        action: entry.action,
        entityType: entry.targetUserId ? 'user' : null,
        entityId: entry.targetUserId ?? null,
        summary: activityActionLabel(entry.action),
        metadata: typeof email === 'string' ? { ...rest, email: maskEmail(email) } : rest,
      },
    );
  },

  /** Newest-first target-related audit rows (action `targets.*`) for one organisation. */
  async listTargetEntries(orgId: string, limit: number): Promise<OrgAuditHistoryRow[]> {
    return platformAdminAuditRepository.findOrgHistory(orgId, 'targets.', limit);
  },

  /** Newest-first team changes (members, invites, roles, homeworkers) for one organisation, in one query. */
  async listTeamEntries(orgId: string, limit: number): Promise<OrgAuditHistoryRow[]> {
    return platformAdminAuditRepository.findOrgHistory(orgId, [...TEAM_HISTORY_PREFIXES], limit);
  },
};
