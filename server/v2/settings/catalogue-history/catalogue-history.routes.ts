import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { validate } from '../../middlewares/validation.middleware';
import { catalogueHistoryController } from './catalogue-history.controller';
import { listChangesValidator, stampsValidator } from './catalogue-history.validator';
import type { OrgRole } from '../../utils/scope';

const router = Router();

/** The change log is for the Super Admin only; an impersonating platform admin is an agency owner here. */
export function platformAdminOnly(req: Request, res: Response, next: NextFunction): void {
  const roles = (req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? '']) as OrgRole[];
  if (!roles.includes('platform_admin')) {
    res.status(403).json({ message: 'You do not have permission to perform this action' });
    return;
  }
  next();
}

router.use(platformAdminOnly);
router.get('/', validate(listChangesValidator), catalogueHistoryController.list);
router.get('/tables', catalogueHistoryController.tables);
router.get('/stamps', validate(stampsValidator), catalogueHistoryController.stamps);

export default router;
