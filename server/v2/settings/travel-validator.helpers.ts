import { z } from 'zod';
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { AnyZodObject } from 'zod';
import { validate } from '../middlewares/validation.middleware';

/** A relation id the settings page may send as "" (no value) or null; the service stores both as null. */
export const optionalId = (label: string) =>
  z.union([z.string().uuid(`Invalid ${label}`), z.literal('')]).nullable().optional();

/** Free text that may be cleared with "" or null. */
export const optionalText = (max: number) => z.string().max(max).nullable().optional();

export const requiredName = (label: string) => z.string().trim().min(1, `${label} is required`).max(200);

export const uuidList = (label: string) => z.array(z.string().uuid(`Invalid ${label}`)).max(500);

export const isActiveField = z.boolean().optional();

export const idParamsFor = (label: string) => z.object({ id: z.string().uuid(`Invalid ${label} id`) });

/** "" and null both mean "no value". */
export function emptyToNull(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Everyone except the platform admin (an impersonating one included) creates through the quick-add forms. */
export function isQuickAddCaller(req: Request): boolean {
  const roles = req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? ''];
  return !roles.includes('platform_admin');
}

/**
 * Create validation that depends on who is asking. The quote / booking / enquiry forms quick-add a missing item
 * with the EVERYDAY roles; those requests may only send the few identifying fields (never is_active, links or
 * audit columns). The Super Admin's full form sends the whole payload.
 */
export function validateCreateByRole(quickAdd: AnyZodObject, full: AnyZodObject): RequestHandler {
  const quick = validate(quickAdd);
  const admin = validate(full);
  return (req: Request, res: Response, next: NextFunction) => {
    const roles = req.orgRoles && req.orgRoles.length > 0 ? req.orgRoles : [req.orgRole ?? ''];
    return roles.includes('platform_admin') ? admin(req, res, next) : quick(req, res, next);
  };
}
