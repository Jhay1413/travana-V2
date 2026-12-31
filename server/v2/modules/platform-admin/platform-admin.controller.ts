import type { Request, Response } from 'express';
import { getRequestActor } from '../../utils/request-actor';
import { asyncHandler } from '../../utils/async-handler';
import { successResponse } from '../../utils/response';
import { AppError } from '../../utils/error-handler';
import { getUserId } from '../../utils/get-user-id';
import {
  platformAdminService,
  type AdminActor,
  type AssignableOrgRole,
} from './platform-admin.service';
import { platformAdminCreditsService } from './platform-admin-credits.service';
import { platformAdminUsageService, type UsageLimitsPatch, type ModelPricingPatch } from './platform-admin-usage.service';
import { socialSettingsService } from '../social-settings/social-settings.service';
import { platformAdminAiService } from './platform-admin-ai.service';
import type { BotConfigInput } from '../bot-config/bot-config.repository';
import type { KbCreateInput, KbUpdateInput } from '../knowledge-base/knowledge-base.repository';
import { userOrgRolesService } from '../user-org-roles/user-org-roles.service';

function getStrParam(req: Request, key: string): string {
  const raw = req.params[key];
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) throw new AppError(`${key} is required`, 400);
  return val;
}

function buildActor(req: Request): AdminActor {
  return getRequestActor(req);
}

export const platformAdminController = {
  listOrgs: asyncHandler(async (req: Request, res: Response) => {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const data = await platformAdminService.listOrganizations(search);
    successResponse(res, data);
  }),

  getOrg: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminService.getOrganization(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  suspend: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const reason = String(req.body?.reason ?? '');
    await platformAdminService.suspend(getStrParam(req, 'id'), actor, reason);
    successResponse(res, null, 'Organization suspended');
  }),

  activate: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    await platformAdminService.activate(getStrParam(req, 'id'), actor);
    successResponse(res, null, 'Organization activated');
  }),

  changePlan: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const { plan, seatLimit } = req.body as { plan: string; seatLimit?: number };
    await platformAdminService.changePlan(getStrParam(req, 'id'), plan, seatLimit, actor);
    successResponse(res, null, 'Plan updated');
  }),

  listUsers: asyncHandler(async (req: Request, res: Response) => {
    const { orgId, search, limit, offset } = req.query as Record<string, string | undefined>;
    const data = await platformAdminService.listUsersAcrossOrgs({
      orgId:  orgId  || undefined,
      search: search || undefined,
      limit:  Number(limit  ?? 50),
      offset: Number(offset ?? 0),
    });
    successResponse(res, data);
  }),

  getUser: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminService.getUserAcrossOrgs(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  listOrgUsers: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminService.listUsersByOrg(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  changeUserRole: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    const orgRole = req.body?.orgRole as AssignableOrgRole;
    await platformAdminService.changeUserOrgRole(orgId, userId, orgRole, actor);
    successResponse(res, null, 'User role updated');
  }),

  deactivateUser: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    await platformAdminService.deactivateUser(orgId, userId, actor, reason);
    successResponse(res, null, 'User deactivated');
  }),

  reactivateUser: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    await platformAdminService.reactivateUser(orgId, userId, actor);
    successResponse(res, null, 'User reactivated');
  }),

  listOrgBranches: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminService.listBranchesByOrg(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  impersonate: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = getStrParam(req, 'id');
    const org = await platformAdminService.startImpersonation(orgId, actor);
    // Shadow flag on the session. orgBranchScope + resolveOrgAndBranchForUser
    // honor this when user.role === 'platform_admin'.
    req.session.impersonateOrgId   = orgId;
    req.session.impersonateActorId = actor.userId;
    await new Promise<void>((resolve, reject) =>
      req.session.save((err) => (err ? reject(err) : resolve())),
    );
    successResponse(res, { orgId, orgName: org.name }, 'Impersonating organization');
  }),

  stopImpersonating: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = req.session.impersonateOrgId ?? null;
    await platformAdminService.stopImpersonation(orgId, actor);
    delete req.session.impersonateOrgId;
    delete req.session.impersonateActorId;
    await new Promise<void>((resolve, reject) =>
      req.session.save((err) => (err ? reject(err) : resolve())),
    );
    successResponse(res, null, 'Stopped impersonating');
  }),

  listUserRoles: asyncHandler(async (req: Request, res: Response) => {
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    const roles = await userOrgRolesService.listForUser(userId, orgId);
    successResponse(res, { roles });
  }),

  addUserRoleMulti: asyncHandler(async (req: Request, res: Response) => {
    const actor  = buildActor(req);
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    const role   = String(req.body?.role ?? '');
    await userOrgRolesService.addRole(userId, orgId, role, actor);
    successResponse(res, null, 'Role added');
  }),

  removeUserRoleMulti: asyncHandler(async (req: Request, res: Response) => {
    const actor  = buildActor(req);
    const orgId  = getStrParam(req, 'id');
    const userId = getStrParam(req, 'userId');
    const role   = getStrParam(req, 'role');
    await userOrgRolesService.removeRole(userId, orgId, role, actor);
    successResponse(res, null, 'Role removed');
  }),

  getCreditSummary: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminCreditsService.getSummary(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  updateCreditLimit: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = getStrParam(req, 'id');
    const { limit, enabled } = req.body as { limit: number | null; enabled?: boolean };
    await platformAdminCreditsService.updateLimit(orgId, limit, enabled, actor);
    successResponse(res, null, 'Credit limit updated');
  }),

  updateOveragePrice: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = getStrParam(req, 'id');
    const { priceCents } = req.body as { priceCents: number };
    await platformAdminCreditsService.updateOveragePrice(orgId, priceCents, actor);
    successResponse(res, null, 'Overage price updated');
  }),

  topUpCredits: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = getStrParam(req, 'id');
    const { credits, reason } = req.body as { credits: number; reason?: string };
    await platformAdminCreditsService.topUp(orgId, credits, actor, reason);
    successResponse(res, null, 'Credit top-up recorded');
  }),

  getUsageHistory: asyncHandler(async (req: Request, res: Response) => {
    const orgId  = getStrParam(req, 'id');
    const months = Number((req.query.months as string | undefined) ?? 12);
    const data = await platformAdminCreditsService.listUsageHistory(orgId, months);
    successResponse(res, data);
  }),

  listCharges: asyncHandler(async (req: Request, res: Response) => {
    const orgId = getStrParam(req, 'id');
    const { status, limit, offset } = req.query as Record<string, string | undefined>;
    const data = await platformAdminCreditsService.listCharges(orgId, {
      status: status as 'pending' | 'invoiced' | 'paid' | 'written_off' | undefined,
      limit:  Number(limit  ?? 100),
      offset: Number(offset ?? 0),
    });
    successResponse(res, data);
  }),

  writeOffCharge: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId    = getStrParam(req, 'id');
    const chargeId = getStrParam(req, 'chargeId');
    const reason   = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    await platformAdminCreditsService.writeOffCharge(orgId, chargeId, actor, reason);
    successResponse(res, null, 'Charge written off');
  }),

  getOrgUsage: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminUsageService.getOrgUsage(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  getOrgUsageHistory: asyncHandler(async (req: Request, res: Response) => {
    const orgId  = getStrParam(req, 'id');
    const months = Number((req.query.months as string | undefined) ?? 6);
    const data = await platformAdminUsageService.getOrgUsageHistory(orgId, months);
    successResponse(res, data);
  }),

  updateUsageLimits: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const orgId = getStrParam(req, 'id');
    const patch = req.body as UsageLimitsPatch;
    const data = await platformAdminUsageService.updateUsageLimits(orgId, patch, actor);
    successResponse(res, data, 'Usage limits updated');
  }),

  getUnlimited: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminUsageService.getUnlimited(getStrParam(req, 'id')));
  }),

  updateUnlimited: asyncHandler(async (req: Request, res: Response) => {
    const patch = req.body as { isellChecks?: boolean; whatsapp?: boolean; sms?: boolean };
    const data = await platformAdminUsageService.updateUnlimited(getStrParam(req, 'id'), patch, buildActor(req));
    successResponse(res, data, 'Limits updated');
  }),

  getSocialAccounts: asyncHandler(async (req: Request, res: Response) => {
    const data = await socialSettingsService.getAllowList(getStrParam(req, 'id'));
    successResponse(res, data);
  }),

  setSocialAccounts: asyncHandler(async (req: Request, res: Response) => {
    const { accountIds } = req.body as { accountIds: number[] };
    const data = await socialSettingsService.setAllowList(getStrParam(req, 'id'), accountIds, getUserId(req));
    successResponse(res, data, 'OnlySocials accounts updated');
  }),

  // AI Assistant for one agency (Super Admin only; the agency's own scope is never used).
  getOrgBotConfig: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminAiService.getBotConfig(getStrParam(req, 'id')), 'Bot config');
  }),

  updateOrgBotConfig: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminAiService.updateBotConfig(getStrParam(req, 'id'), req.body as BotConfigInput, getUserId(req));
    successResponse(res, data, 'Bot config saved');
  }),

  enableOrgBot: asyncHandler(async (req: Request, res: Response) => {
    const { mode } = (req.body ?? {}) as { mode?: string };
    successResponse(res, await platformAdminAiService.enableBot(getStrParam(req, 'id'), mode), 'AI auto-reply enabled');
  }),

  disableOrgBot: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminAiService.disableBot(getStrParam(req, 'id')), 'AI auto-reply disabled');
  }),

  setOrgBotMode: asyncHandler(async (req: Request, res: Response) => {
    const { mode } = req.body as { mode: string };
    successResponse(res, await platformAdminAiService.setBotMode(getStrParam(req, 'id'), mode), 'Mode updated');
  }),

  listOrgKnowledge: asyncHandler(async (req: Request, res: Response) => {
    successResponse(res, await platformAdminAiService.listKnowledge(getStrParam(req, 'id')), 'Knowledge base entries');
  }),

  createOrgKnowledge: asyncHandler(async (req: Request, res: Response) => {
    const row = await platformAdminAiService.createKnowledge(getStrParam(req, 'id'), req.body as KbCreateInput, getUserId(req));
    successResponse(res, row, 'Entry created', 201);
  }),

  updateOrgKnowledge: asyncHandler(async (req: Request, res: Response) => {
    const row = await platformAdminAiService.updateKnowledge(getStrParam(req, 'id'), getStrParam(req, 'entryId'), req.body as KbUpdateInput);
    successResponse(res, row, 'Entry updated');
  }),

  removeOrgKnowledge: asyncHandler(async (req: Request, res: Response) => {
    await platformAdminAiService.removeKnowledge(getStrParam(req, 'id'), getStrParam(req, 'entryId'));
    successResponse(res, { ok: true }, 'Entry deleted');
  }),

  getUsageOverview: asyncHandler(async (req: Request, res: Response) => {
    const months = Number((req.query.months as string | undefined) ?? 1);
    const data = await platformAdminUsageService.getUsageOverview(months);
    successResponse(res, data);
  }),

  listModelPricing: asyncHandler(async (req: Request, res: Response) => {
    const data = await platformAdminUsageService.listModelPricing();
    successResponse(res, data);
  }),

  upsertModelPricing: asyncHandler(async (req: Request, res: Response) => {
    const actor = buildActor(req);
    const model = getStrParam(req, 'model');
    const patch = req.body as ModelPricingPatch;
    const data = await platformAdminUsageService.upsertModelPricing(model, patch, actor);
    successResponse(res, data, 'Model pricing updated');
  }),

  listAudit: asyncHandler(async (req: Request, res: Response) => {
    const { actorId, orgId, action, limit, offset } = req.query as Record<string, string | undefined>;
    const data = await platformAdminService.listAuditLog({
      actorId: actorId || undefined,
      orgId:   orgId   || undefined,
      action:  action  || undefined,
      limit:  Number(limit  ?? 50),
      offset: Number(offset ?? 0),
    });
    successResponse(res, data);
  }),
};
