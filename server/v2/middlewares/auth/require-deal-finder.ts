import type { Request, Response, NextFunction } from 'express';
import { DEAL_FINDER_ROLE } from '@shared/schema';
import { authStorage } from './storage';
import { getUserId } from '../../utils/get-user-id';
import { accountBlock, rejectBlockedSession } from './account-standing';
import { userActivityService } from '../../modules/user/user-activity.service';

/**
 * Only a Deal finder account (user.role 'deal_finder') passes. Platform admins and staff are refused (403): this mount
 * is a different world from the agency one. A deactivated account loses access and its session (401 ACCOUNT_DEACTIVATED).
 */
export async function requireDealFinder(req: Request, res: Response, next: NextFunction): Promise<void> {
  const userId = getUserId(req);
  if (!userId) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  const dbUser = await authStorage.getUser(userId);
  if (!dbUser) {
    res.status(401).json({ message: 'Unauthorized' });
    return;
  }

  const block = accountBlock(dbUser, null);
  if (block) {
    rejectBlockedSession(req, res, block);
    return;
  }

  if (dbUser.role !== DEAL_FINDER_ROLE) {
    res.status(403).json({ message: 'Deal finder access only' });
    return;
  }

  userActivityService.touch(userId);
  next();
}
