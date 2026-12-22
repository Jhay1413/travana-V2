import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/error-handler";

/**
 * Every billing change (POST/PATCH/DELETE) is refused while a Super Admin is signed in as the agency: they carry the
 * agency owner's role there, but spending the agency's money or changing its plan is not theirs to do. The page shows the
 * same state as view only.
 */
export function refuseWhileImpersonating(req: Request, _res: Response, next: NextFunction): void {
  if (req.impersonating === true) {
    next(new AppError("View only while signed in as this agency", 403, true, "BILLING_IMPERSONATION_READ_ONLY"));
    return;
  }
  next();
}
