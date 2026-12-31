import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { AppError } from '../../utils/error-handler';
import { inviteRepository, type PendingInviteRow } from './invite.repository';
import { branchRepository } from '../branch/branch.repository';
import { homeworkerService } from '../homeworker/homeworker.service';
import type { InviteHomeworkerInput } from '../homeworker/homeworker.types';
import { INVITE_TTL_MS, newInviteCredentials, sendInviteEmail } from './invite-email.service';
import type { RequestActor } from '../../utils/request-actor';
import { organizationSeatService } from '../organization/organization-seat.service';
import { organizationAuditService, type OrgAuditAction } from '../organization/organization-audit.service';
import { userOrgRolesService } from '../user-org-roles/user-org-roles.service';

export { INVITE_TTL_MS };
const ALLOWED_ROLES = ['branch_manager', 'agent', 'homeworker', 'referral_agent', 'social_media_manager'] as const;
type AllowedRole = (typeof ALLOWED_ROLES)[number];
type BranchInviteRole = Exclude<AllowedRole, 'homeworker'>;

// Branch managers can only invite "downstream" — agents. Homeworkers are
// org-level units and only org admins may invite them.
const BRANCH_MANAGER_INVITABLE: ReadonlySet<AllowedRole> = new Set<AllowedRole>(['agent']);

export interface BranchInvitePayload {
  email:    string;
  branchId: string;
  orgRole:  BranchInviteRole;
  firstName?: string;
  lastName?:  string;
  /** Branch managers only: they also take the Agent role. Owner-only. */
  alsoSells?: boolean;
}

export interface HomeworkerInvitePayload extends InviteHomeworkerInput {
  orgRole: 'homeworker';
  /** Never allowed: refused below. */
  alsoSells?: boolean;
}

export type SendInvitePayload = BranchInvitePayload | HomeworkerInvitePayload;

export interface AcceptInvitePayload {
  token:       string;
  firstName:   string;
  lastName:    string;
  phoneNumber: string;
  password:    string;
}

export interface ActorContext {
  orgId:       string;
  userId:      string | null;
  orgRole:     string;
  branchId:    string | null;
  /** Who is acting, for the audit log (ip, user agent, impersonation). */
  requestActor?: RequestActor;
}

function isBranchManager(actor: ActorContext): boolean {
  return actor.orgRole === 'branch_manager';
}

function assertManagerCanInvite(actor: ActorContext, payload: BranchInvitePayload) {
  if (!isBranchManager(actor)) return;
  if (!actor.branchId) {
    throw new AppError('You must belong to a branch to invite teammates', 403);
  }
  if (payload.branchId !== actor.branchId) {
    throw new AppError('You can only invite to your own branch', 403);
  }
  if (!BRANCH_MANAGER_INVITABLE.has(payload.orgRole)) {
    throw new AppError('Branch managers can only invite agents', 403);
  }
}

/** The extra Agent role is for branch manager invites only, and only the owner may give it. */
function assertCanSetAlsoSells(actor: ActorContext, orgRole: AllowedRole) {
  if (orgRole !== 'branch_manager') {
    throw new AppError('Only a branch manager can also sell', 400);
  }
  if (actor.orgRole !== 'org_admin' && actor.orgRole !== 'platform_admin') {
    throw new AppError('Only the owner can change roles', 403);
  }
}

function roleChangeActor(actor: ActorContext) {
  return actor.requestActor ?? { userId: actor.userId ?? '', ipAddress: null, userAgent: null };
}

function assertManagerCanActOnInvite(actor: ActorContext, invite: PendingInviteRow | { branchId?: string | null }) {
  if (!isBranchManager(actor)) return;
  if (!actor.branchId) {
    throw new AppError('You must belong to a branch to manage invites', 403);
  }
  if (!invite.branchId || invite.branchId !== actor.branchId) {
    throw new AppError('You can only manage invites for your own branch', 403);
  }
}

async function audit(
  actor: ActorContext,
  action: OrgAuditAction,
  targetUserId: string | null,
  metadata: Record<string, unknown>,
): Promise<void> {
  if (!actor.requestActor) return;
  await organizationAuditService.record({ actor: actor.requestActor, action, orgId: actor.orgId, targetUserId, metadata });
}

export const inviteService = {
  async send(payload: SendInvitePayload, actor: ActorContext, requestOrigin?: string | null) {
    const email = payload.email.toLowerCase().trim();
    if (!email) throw new AppError('Email is required', 400);
    if (!ALLOWED_ROLES.includes(payload.orgRole)) {
      throw new AppError('Invalid role', 400);
    }

    // Homeworkers get their own branch: one creation path, org admins only.
    if (payload.orgRole === 'homeworker') {
      if (isBranchManager(actor)) {
        throw new AppError('Only organisation admins can invite homeworkers', 403);
      }
      if (payload.alsoSells) assertCanSetAlsoSells(actor, payload.orgRole);
      const { orgRole: _role, alsoSells: _alsoSells, ...input } = payload;
      // The homeworker service checks seats and writes the audit row itself.
      return homeworkerService.invite(input, actor, requestOrigin);
    }

    assertManagerCanInvite(actor, payload);
    const alsoSells = payload.alsoSells === true;
    if (alsoSells) assertCanSetAlsoSells(actor, payload.orgRole);

    const branch = await branchRepository.findById(payload.branchId, actor.orgId);
    if (!branch) throw new AppError('Branch not found', 404);

    const existing = await inviteRepository.findByEmail(email);
    if (existing) {
      if (!existing.inviteToken) {
        throw new AppError('A user with this email already exists', 409);
      }
      if (existing.orgId !== actor.orgId) {
        throw new AppError('This email is already invited to another organisation', 409);
      }
      if (existing.orgRole !== payload.orgRole) {
        throw new AppError('This email already has a pending invite for a different role; revoke it first', 409);
      }
      // A tick on a repeat invite adds the role if it is missing; leaving it off takes nothing away.
      if (alsoSells) await userOrgRolesService.addRole(existing.id, actor.orgId, 'agent', roleChangeActor(actor));
      // Re-issue token for an existing pending invite (acts like resend)
      return this.resend(existing.id, actor, requestOrigin);
    }

    // Referral partners use the referral hub, not a seat.
    if (payload.orgRole !== 'referral_agent') {
      await organizationSeatService.assertSeatAvailable(actor.orgId);
    }

    const orgName = await inviteRepository.getOrgName(actor.orgId);
    if (!orgName) throw new AppError('Organisation not found', 404);

    const { token, expiry } = newInviteCredentials();
    const userId = crypto.randomUUID();
    const firstName = payload.firstName?.trim() ?? '';
    const lastName = payload.lastName?.trim() ?? '';

    const created = await inviteRepository.createPendingUserWithBranchMembership(
      {
        id: userId,
        name: `${firstName} ${lastName}`.trim() || email,
        email,
        emailVerified: false,
        firstName,
        lastName,
        phoneNumber: '',
        role: 'Agent',
        orgId: actor.orgId,
        orgRole: payload.orgRole,
        inviteToken: token,
        inviteTokenExpiry: expiry,
        invitedBy: actor.userId,
        invitedAt: new Date(),
        inviteAgencyName: orgName,
      } as any,
      {
        orgId: actor.orgId,
        branchId: payload.branchId,
        userId,
        orgRole: payload.orgRole,
        isActive: false,
      },
      alsoSells ? ['agent'] : [],
    );

    await this.sendInviteEmail(email, orgName, token, requestOrigin);
    await audit(actor, 'invite.send', created.id, {
      email,
      orgRole: payload.orgRole,
      branchId: payload.branchId,
      ...(alsoSells ? { alsoSells } : {}),
    });

    return { userId: created.id, email, branchId: payload.branchId, expiresAt: expiry };
  },

  async resend(userId: string, actor: ActorContext, requestOrigin?: string | null) {
    const found = await inviteRepository.findById(userId);
    if (!found || found.orgId !== actor.orgId || !found.inviteToken) {
      throw new AppError('Invite not found', 404);
    }

    if (isBranchManager(actor)) {
      const member = await inviteRepository.findBranchMembershipForUser(actor.orgId, userId);
      assertManagerCanActOnInvite(actor, { branchId: member?.branchId ?? null });
    }

    const orgName = await inviteRepository.getOrgName(actor.orgId);
    if (!orgName) throw new AppError('Organisation not found', 404);

    const { token, expiry } = newInviteCredentials();

    await inviteRepository.updateUser(userId, {
      inviteToken: token,
      inviteTokenExpiry: expiry,
      invitedAt: new Date(),
    });

    await this.sendInviteEmail(found.email, orgName, token, requestOrigin);
    await audit(actor, 'invite.resend', userId, { email: found.email });

    return { userId, email: found.email, expiresAt: expiry };
  },

  async getByToken(token: string) {
    const found = await inviteRepository.findByToken(token);
    if (!found || !found.inviteToken) throw new AppError('Invalid or expired invitation', 400);
    if (!found.inviteTokenExpiry || new Date(found.inviteTokenExpiry) < new Date()) {
      throw new AppError('This invitation has expired', 400);
    }
    return {
      email: found.email,
      orgRole: found.orgRole,
      orgName: found.inviteAgencyName,
      expiresAt: found.inviteTokenExpiry,
    };
  },

  async acceptInvite(payload: AcceptInvitePayload) {
    if (!payload.token) throw new AppError('Token is required', 400);
    if (!payload.firstName?.trim()) throw new AppError('First name is required', 400);
    if (!payload.lastName?.trim()) throw new AppError('Last name is required', 400);
    if (!payload.phoneNumber?.trim()) throw new AppError('Phone number is required', 400);
    if (!payload.password || payload.password.length < 8) {
      throw new AppError('Password must be at least 8 characters', 400);
    }

    const found = await inviteRepository.findByToken(payload.token);
    if (!found || !found.inviteToken) throw new AppError('Invalid or expired invitation', 400);
    if (!found.inviteTokenExpiry || new Date(found.inviteTokenExpiry) < new Date()) {
      throw new AppError('This invitation has expired', 400);
    }
    if (!found.orgId) throw new AppError('Invitation is missing organisation context', 400);

    const hashedPassword = await bcrypt.hash(payload.password, 10);
    const fullName = `${payload.firstName.trim()} ${payload.lastName.trim()}`.trim();

    await inviteRepository.finaliseAcceptedInvite(found.id, found.orgId!, {
      firstName: payload.firstName.trim(),
      lastName: payload.lastName.trim(),
      phoneNumber: payload.phoneNumber.trim(),
      name: fullName,
      password: hashedPassword,
      emailVerified: true,
      inviteToken: null,
      inviteTokenExpiry: null,
      invitedAt: null,
      updatedAt: new Date(),
    });

    return { userId: found.id, email: found.email };
  },

  async listByOrg(actor: ActorContext) {
    const all = await inviteRepository.findPendingByOrg(actor.orgId);
    if (!isBranchManager(actor)) return all;
    if (!actor.branchId) return [];
    return all.filter((inv) => inv.branchId === actor.branchId);
  },

  async revoke(userId: string, actor: ActorContext) {
    const found = await inviteRepository.findById(userId);
    if (!found || found.orgId !== actor.orgId) throw new AppError('Invite not found', 404);
    if (!found.inviteToken) throw new AppError('This member has already accepted — suspend or remove them instead', 400);

    if (isBranchManager(actor)) {
      const member = await inviteRepository.findBranchMembershipForUser(actor.orgId, userId);
      assertManagerCanActOnInvite(actor, { branchId: member?.branchId ?? null });
    }

    // An unaccepted homeworker owns an empty branch: delete it with the user so no orphan is left.
    const ownedBranch = await inviteRepository.findOwnedHomeworkerBranch(userId, actor.orgId);
    if (ownedBranch) {
      await inviteRepository.deletePendingUserWithBranch(userId, actor.orgId, ownedBranch.id);
    } else {
      await inviteRepository.deletePendingUser(userId, actor.orgId);
    }
    // The user row is gone, so the id goes in metadata (the audit FK would reject it as a target).
    // Name is kept too: the row is deleted, so this is the only record of who was revoked.
    await audit(actor, 'invite.revoke', null, {
      revokedUserId: userId,
      email: found.email,
      ...(found.firstName ? { firstName: found.firstName } : {}),
      ...(found.lastName ? { lastName: found.lastName } : {}),
    });
  },

  async sendInviteEmail(email: string, orgName: string, token: string, requestOrigin?: string | null) {
    await sendInviteEmail(email, orgName, token, requestOrigin);
  },
};
