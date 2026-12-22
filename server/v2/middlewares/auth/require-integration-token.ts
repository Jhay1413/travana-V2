import type { NextFunction, Request, Response } from "express";
import { INTEGRATION_TOKEN_KIND_ISELL_CHECK, type IntegrationTokenKind } from "@shared/schema";
import { BILLING_LOCKED_CODE } from "@shared/billing/billing-lock.contract";
import { AppError } from "../../utils/error-handler";
import { billingLockService } from "../../modules/billing/billing-lock.service";
import { bearerOf, integrationTokenService } from "../../modules/integration-token/integration-token.service";

/**
 * Guards a machine-to-machine route (no session): `Authorization: Bearer trv_<prefix>_<secret>`. One or several token
 * kinds are accepted. Sets req.integrationToken = { id, orgId, kind }: an agency token carries its agency (every query behind
 * it must use that orgId), the platform token carries none. Bad, missing, unknown or revoked tokens are one generic 401; a
 * suspended agency is a 403 (ORG_SUSPENDED).
 */
export function requireIntegrationToken(kinds: IntegrationTokenKind | IntegrationTokenKind[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      req.integrationToken = await integrationTokenService.authenticate(bearerOf(req.header("authorization")), kinds);
      // A billing-locked agency's integrations stop until it pays (cached lookup; a failed lookup lets the call through).
      // The platform token has no agency: each job is checked against its own agency by the platform tools.
      const lock = req.integrationToken.orgId ? await billingLockService.getLock(req.integrationToken.orgId) : null;
      if (lock) {
        res.status(403).json({ success: false, message: "This agency's Travana plan is locked. Contact the agency owner.", code: BILLING_LOCKED_CODE });
        return;
      }
      next();
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 401) {
        res.setHeader("WWW-Authenticate", "Bearer");
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      next(err);
    }
  };
}

/**
 * After requireIntegrationToken on a router that accepts both kinds: lets only an agency token through (the agency REST
 * endpoints). The platform token gets the same generic 401 as any bad token.
 */
export function requireAgencyToken(req: Request, res: Response, next: NextFunction): void {
  if (req.integrationToken?.kind !== INTEGRATION_TOKEN_KIND_ISELL_CHECK || !req.integrationToken.orgId) {
    res.setHeader("WWW-Authenticate", "Bearer");
    res.status(401).json({ success: false, message: "Unauthorized" });
    return;
  }
  next();
}
