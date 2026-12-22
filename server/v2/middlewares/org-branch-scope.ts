import { Request, Response, NextFunction } from 'express';
import { authStorage } from './auth/storage';
import { branchMemberRepository } from '../modules/branch-member/branch-member.repository';
import { userOrgRolesRepository } from '../modules/user-org-roles/user-org-roles.repository';
import { primaryRole } from '../modules/user-org-roles/user-org-roles.service';
import { getUserId } from '../../utils/get-user-id';
import { accountBlock, isOrgSuspendedFor, rejectBlockedSession, rejectOrgSuspended } from './auth/account-standing';
import { organizationRepository } from '../modules/organization/organization.repository';
import { resolveAccountBlock } from './auth/resolve-account-block';
import { enforceBillingLock } from './auth/billing-lock';
import { DEAL_FINDER_ROLE } from '@shared/schema';
import { userActivityService } from '../modules/user/user-activity.service';

async function resolveOrgScope(req: Request, res: Response, next: NextFunction): Promise<void> {
  const sessionUser = (req as any).user;
  const userId = getUserId(req) ?? sessionUser?.userId ?? sessionUser?.id;

  if (!userId) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  const dbUser = await authStorage.getUser(userId);
  if (!dbUser) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  // Banned (deactivated or removed) accounts are refused before anything else,
  // platform admins included. Their session is destroyed so the cookie is dead.
  const banBlock = accountBlock(dbUser, null);
  if (banBlock) {
    rejectBlockedSession(req, res, banBlock);
    return;
  }

  // A Deal finder belongs to no agency: every staff mount is closed to it, even when an org id or a membership is
  // somehow present on the row (it must never be scoped as an agency member, or as cross-tenant).
  if (dbUser.role === DEAL_FINDER_ROLE) {
    res.status(403).json({ message: 'Deal finder accounts cannot use this area' });
    return;
  }

  if (dbUser.role === 'platform_admin') {
    // Impersonating: scope the request to the target org as if we were an org_admin there.
    // This makes tenant services apply org filtering instead of the cross-tenant
    // short-circuit (e.g. booking.service.ts effectiveOrgId).
    const impersonateOrgId = req.session?.impersonateOrgId;
    if (impersonateOrgId) {
      req.orgId    = impersonateOrgId;
      req.branchId = null;
      req.orgRoles = ['org_admin'];
      req.orgRole  = 'org_admin';
      req.branchType = null;
      req.ownsHomeworkerBranch = false;
      req.impersonating = true;
      return next();
    }

    req.orgId    = '';
    req.branchId = null;
    req.orgRoles = ['platform_admin'];
    req.orgRole  = 'platform_admin';
    req.branchType = null;
    req.ownsHomeworkerBranch = false;
    return next();
  }

  const membership = await branchMemberRepository.findActiveContextByUserId(userId);

  // Suspension = memberships exist but none is active. The standing query only runs
  // when there is no active context, so the normal request pays nothing extra.
  const block = await resolveAccountBlock(dbUser, Boolean(membership));
  if (block) {
    rejectBlockedSession(req, res, block);
    return;
  }

  const orgId      = membership?.orgId ?? dbUser.orgId ?? null;

  if (!orgId) {
    res.status(403).json({ message: 'No organisation context' });
    return;
  }

  // Suspended organisation: the flag arrives with the membership query. Only a user
  // with no active membership (legacy orgId) needs a separate lookup.
  const orgIsActive = membership ? membership.orgIsActive : (await organizationRepository.findById(orgId))?.isActive;
  if (isOrgSuspendedFor(dbUser, orgIsActive)) {
    rejectOrgSuspended(res);
    return;
  }

  // Effective roles = junction-table set ∪ active branch membership role.
  // Fall back to legacy user.orgRole if the junction is somehow empty (backfill
  // should have prevented this, but stay defensive for edge cases).
  const fromJunction = await userOrgRolesRepository.findRolesByUserAndOrg(userId, orgId);
  const roleSet      = new Set<string>(fromJunction);
  if (membership?.orgRole) roleSet.add(membership.orgRole);
  if (roleSet.size === 0 && dbUser.orgRole) roleSet.add(dbUser.orgRole);

  const roles = Array.from(roleSet);
  req.orgId    = orgId;
  req.branchId = membership?.branchId ?? null;
  req.branchType = membership ? (membership.branchType === 'homeworker' ? 'homeworker' : 'shop') : null;
  req.ownsHomeworkerBranch = membership?.branchType === 'homeworker' && membership.ownerUserId === userId;
  req.orgRoles = roles;
  req.orgRole  = primaryRole(roles) ?? (dbUser.orgRole ?? '');

  // Stripe-managed agency locked for non-payment or a pause: staff are refused, the owner keeps Billing (see billing-lock.ts).
  if (!(await enforceBillingLock(req, res))) return;
  return next();
}

/**
 * Resolves the org/branch/role scope. Once a request is admitted (every next() above),
 * the user's "last seen" stamp is refreshed, throttled and fire-and-forget. Rejected
 * requests (banned, suspended, no org) are not recorded as activity.
 */
export async function orgBranchScope(req: Request, res: Response, next: NextFunction): Promise<void> {
  await resolveOrgScope(req, res, (err?: unknown) => {
    if (err === undefined) {
      const sessionUser = (req as Request & { user?: { userId?: string; id?: string } }).user;
      userActivityService.touch(getUserId(req) ?? sessionUser?.userId ?? sessionUser?.id);
    }
    next(err);
  });
}
