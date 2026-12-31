import { Router } from 'express';
import { platformAdminController } from './platform-admin.controller';
import { isellSettingsController } from '../isell-settings/isell-settings.controller';
import { isellCredentialsController } from '../isell-settings/isell-credentials.controller';
import { isellTestLoginLimiter } from '../isell-settings/isell-credentials.limiter';
import { noResponseLog } from '../../middlewares/no-response-log';
import { isellCredentialsValidator, isellModeValidator, isellOrgParamsValidator, isellPauseValidator, isellUpdateValidator } from '../isell-settings/isell-settings.validator';
import isellPlatformRoutes from '../isell-platform/isell-platform.routes';
import { isAuthenticated, requirePlatformAdmin } from '../../middlewares/auth';
import { validate } from '../../middlewares/validation.middleware';
import {
  orgIdParamSchema,
  suspendOrgSchema,
  activateOrgSchema,
  changePlanSchema,
  auditLogQuerySchema,
  listUsersQuerySchema,
  userIdParamSchema,
  changeUserRoleSchema,
  deactivateUserSchema,
  updateCreditLimitSchema,
  updateOveragePriceSchema,
  topUpCreditsSchema,
  usageHistoryQuerySchema,
  listChargesQuerySchema,
  writeOffChargeSchema,
  orgUserIdParamsSchema,
  addUserRoleBodySchema,
  removeUserRoleParamsSchema,
  usageHistoryMonthsQuerySchema,
  updateUsageLimitsSchema,
  updateUnlimitedSchema,
  usageOverviewQuerySchema,
  upsertModelPricingSchema,
  setSocialAccountsSchema,
  orgBotConfigUpdateSchema,
  orgBotEnableSchema,
  orgBotModeSchema,
  orgKnowledgeCreateSchema,
  orgKnowledgeUpdateSchema,
  orgKnowledgeEntryParamsSchema,
  createPlanSchema,
  updatePlanSchema,
  planCodeParamSchema,
  orgBillingModeSchema,
  orgBillingCreditSchema,
} from './platform-admin.validator';
import { platformAdminPlansController } from './platform-admin-plans.controller';
import { platformAdminBillingController } from './platform-admin-billing.controller';

import { dealFinderAdminController } from '../deal-finder/deal-finder-admin.controller';
import {
  createDealFinderValidator,
  deactivateDealFinderValidator,
  dealFinderIdParamValidator,
  setDealFinderPasswordValidator,
} from '../deal-finder/deal-finder-admin.validator';
import { communityPostController } from '../community-post/community-post.controller';
import { adminListCommunityPostsSchema, adminSetCommunityPostStatusSchema } from '../community-post/community-post.validator';
import { communityPostImportController } from '../community-post-import/community-post-import.controller';
import { importCommunityPostsSchema } from '../community-post-import/community-post-import.validator';

const router = Router();

// Router-level guards: every endpoint in this module requires authentication
// AND a verified platform_admin role (DB-backed; never trusts req.orgRole).
router.use(isAuthenticated);
router.use(requirePlatformAdmin);

// Organizations
router.get(   '/organizations',                requirePlatformAdmin,                                          platformAdminController.listOrgs);
router.get(   '/organizations/:id',            requirePlatformAdmin, validate(orgIdParamSchema),              platformAdminController.getOrg);
router.patch( '/organizations/:id/suspend',    requirePlatformAdmin, validate(suspendOrgSchema),              platformAdminController.suspend);
router.patch( '/organizations/:id/activate',   requirePlatformAdmin, validate(activateOrgSchema),             platformAdminController.activate);
router.patch( '/organizations/:id/plan',       requirePlatformAdmin, validate(changePlanSchema),              platformAdminController.changePlan);

// Org billing panel: read, billing mode, resync from Stripe, grant account credit (each action is audited)
router.get(   '/organizations/:id/billing',          requirePlatformAdmin, validate(orgIdParamSchema),        platformAdminBillingController.get);
router.post(  '/organizations/:id/billing/mode',     requirePlatformAdmin, validate(orgBillingModeSchema),    platformAdminBillingController.setMode);
router.post(  '/organizations/:id/billing/resync',   requirePlatformAdmin, validate(orgIdParamSchema),        platformAdminBillingController.resync);
router.post(  '/organizations/:id/billing/credit',   requirePlatformAdmin, validate(orgBillingCreditSchema),  platformAdminBillingController.credit);

// iSell booking check per agency: who reads iSell (off / own Grok Bot / Travana platform Grok Bot), the vault entry NAME
// (never a password), connection state, pause / resume, daily cap. Each change is audited.
router.get(   '/organizations/:id/isell',            requirePlatformAdmin, validate(isellOrgParamsValidator),   isellSettingsController.adminGet);
router.put(   '/organizations/:id/isell/mode',       requirePlatformAdmin, validate(isellModeValidator),        isellSettingsController.adminSetMode);
router.patch( '/organizations/:id/isell',            requirePlatformAdmin, validate(isellUpdateValidator),      isellSettingsController.adminUpdate);
router.post(  '/organizations/:id/isell/connect',    requirePlatformAdmin, validate(isellOrgParamsValidator),   isellSettingsController.adminConnect);
router.post(  '/organizations/:id/isell/pause',      requirePlatformAdmin, validate(isellPauseValidator),       isellSettingsController.adminPause);
router.post(  '/organizations/:id/isell/resume',     requirePlatformAdmin, validate(isellOrgParamsValidator),   isellSettingsController.adminResume);
// The agency's own iSell login (reader mode): write-only, replies carry no username or password and are never logged.
router.get(   '/organizations/:id/isell/credentials',               requirePlatformAdmin, noResponseLog, validate(isellOrgParamsValidator),   isellCredentialsController.get);
router.put(   '/organizations/:id/isell/credentials',               requirePlatformAdmin, noResponseLog, validate(isellCredentialsValidator), isellCredentialsController.save);
router.delete('/organizations/:id/isell/credentials',               requirePlatformAdmin, noResponseLog, validate(isellOrgParamsValidator),   isellCredentialsController.remove);
router.post(  '/organizations/:id/isell/test-login',                requirePlatformAdmin, noResponseLog, validate(isellOrgParamsValidator),   isellTestLoginLimiter, isellCredentialsController.testLogin);
router.post(  '/organizations/:id/isell/confirm-trading-name',      requirePlatformAdmin, noResponseLog, validate(isellOrgParamsValidator),   isellCredentialsController.confirmTradingName);
router.post(  '/organizations/:id/isell/reset-trading-name',        requirePlatformAdmin, noResponseLog, validate(isellOrgParamsValidator),   isellCredentialsController.resetTradingName);

// The ONE platform Grok Bot: its token and its routine webhook
router.use(   '/isell-platform', isellPlatformRoutes);

// Plan catalogue: every plan (archived too); agencies read the public list from GET /plans
router.get(   '/plans',                        requirePlatformAdmin,                                          platformAdminPlansController.list);
router.post(  '/plans',                        requirePlatformAdmin, validate(createPlanSchema),              platformAdminPlansController.create);
router.patch( '/plans/:code',                  requirePlatformAdmin, validate(updatePlanSchema),              platformAdminPlansController.update);
router.post(  '/plans/:code/archive',          requirePlatformAdmin, validate(planCodeParamSchema),           platformAdminPlansController.archive);
router.get(   '/plans-stripe-status',          requirePlatformAdmin,                                          platformAdminPlansController.stripeStatus);
router.post(  '/plans/:code/sync-stripe',      requirePlatformAdmin, validate(planCodeParamSchema),           platformAdminPlansController.syncStripe);

// Community posts (platform-wide scraper feed): list every status, hide / unhide
router.get(   '/community-posts',              requirePlatformAdmin, validate(adminListCommunityPostsSchema),       communityPostController.adminList);
router.patch( '/community-posts/:id',          requirePlatformAdmin, validate(adminSetCommunityPostStatusSchema),   communityPostController.adminSetStatus);
router.post(  '/community-posts/import',       requirePlatformAdmin, validate(importCommunityPostsSchema),          communityPostImportController.import);

// Deal finders: logins with no agency that add and manage community deals (see modules/deal-finder)
router.get(   '/deal-finders',                       requirePlatformAdmin,                                          dealFinderAdminController.list);
router.post(  '/deal-finders',                       requirePlatformAdmin, validate(createDealFinderValidator),     dealFinderAdminController.create);
router.patch( '/deal-finders/:id/deactivate',        requirePlatformAdmin, validate(deactivateDealFinderValidator), dealFinderAdminController.deactivate);
router.patch( '/deal-finders/:id/reactivate',        requirePlatformAdmin, validate(dealFinderIdParamValidator),    dealFinderAdminController.reactivate);
router.post(  '/deal-finders/:id/password',          requirePlatformAdmin, validate(setDealFinderPasswordValidator), dealFinderAdminController.setPassword);

// Cross-org user directory
router.get(   '/users',                        requirePlatformAdmin, validate(listUsersQuerySchema),          platformAdminController.listUsers);
router.get(   '/users/:id',                    requirePlatformAdmin, validate(userIdParamSchema),             platformAdminController.getUser);

// Org-scoped users (recovery actions)
router.get(   '/organizations/:id/users',                requirePlatformAdmin, validate(orgIdParamSchema),     platformAdminController.listOrgUsers);
router.patch( '/organizations/:id/users/:userId/role',   requirePlatformAdmin, validate(changeUserRoleSchema), platformAdminController.changeUserRole);
router.patch( '/organizations/:id/users/:userId/deactivate', requirePlatformAdmin, validate(deactivateUserSchema), platformAdminController.deactivateUser);
router.patch( '/organizations/:id/users/:userId/reactivate', requirePlatformAdmin, validate(deactivateUserSchema), platformAdminController.reactivateUser);

// Multi-role: full role-set management per user (used by the chip editor).
router.get(   '/organizations/:id/users/:userId/roles',         requirePlatformAdmin, validate(orgUserIdParamsSchema),      platformAdminController.listUserRoles);
router.post(  '/organizations/:id/users/:userId/roles',         requirePlatformAdmin, validate(addUserRoleBodySchema),      platformAdminController.addUserRoleMulti);
router.delete('/organizations/:id/users/:userId/roles/:role',   requirePlatformAdmin, validate(removeUserRoleParamsSchema), platformAdminController.removeUserRoleMulti);

// Org-scoped branches (read-only — admin uses impersonation for writes)
router.get(   '/organizations/:id/branches',   requirePlatformAdmin, validate(orgIdParamSchema),              platformAdminController.listOrgBranches);

// Impersonation
router.post(  '/organizations/:id/impersonate', requirePlatformAdmin, validate(orgIdParamSchema),             platformAdminController.impersonate);
router.delete('/impersonate',                   requirePlatformAdmin,                                          platformAdminController.stopImpersonating);

// SMS credits (per-org configuration + usage + overage billing)
router.get(   '/organizations/:id/credits',                          requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.getCreditSummary);
router.patch( '/organizations/:id/credits/limit',                    requirePlatformAdmin, validate(updateCreditLimitSchema),     platformAdminController.updateCreditLimit);
router.patch( '/organizations/:id/credits/price',                    requirePlatformAdmin, validate(updateOveragePriceSchema),    platformAdminController.updateOveragePrice);
router.post(  '/organizations/:id/credits/topup',                    requirePlatformAdmin, validate(topUpCreditsSchema),          platformAdminController.topUpCredits);
router.get(   '/organizations/:id/credits/usage',                    requirePlatformAdmin, validate(usageHistoryQuerySchema),     platformAdminController.getUsageHistory);
router.get(   '/organizations/:id/credits/charges',                  requirePlatformAdmin, validate(listChargesQuerySchema),      platformAdminController.listCharges);
router.patch( '/organizations/:id/credits/charges/:chargeId/write-off', requirePlatformAdmin, validate(writeOffChargeSchema),     platformAdminController.writeOffCharge);

// AI + SendSeven usage limits & metering (monitoring + config; see docs/ai-usage-limits-plan.md)
router.get(   '/organizations/:id/usage',            requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.getOrgUsage);
router.get(   '/organizations/:id/usage/history',     requirePlatformAdmin, validate(usageHistoryMonthsQuerySchema), platformAdminController.getOrgUsageHistory);
router.patch( '/organizations/:id/usage-limits',      requirePlatformAdmin, validate(updateUsageLimitsSchema),     platformAdminController.updateUsageLimits);
// "Unlimited" per agency: iSell checks, WhatsApp allowance, text allowance. Audited.
router.get(   '/organizations/:id/unlimited',         requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.getUnlimited);
router.patch( '/organizations/:id/unlimited',         requirePlatformAdmin, validate(updateUnlimitedSchema),       platformAdminController.updateUnlimited);
router.get(   '/usage/overview',                      requirePlatformAdmin, validate(usageOverviewQuerySchema),    platformAdminController.getUsageOverview);
router.get(   '/model-pricing',                       requirePlatformAdmin,                                          platformAdminController.listModelPricing);
router.put(   '/model-pricing/:model',                requirePlatformAdmin, validate(upsertModelPricingSchema),    platformAdminController.upsertModelPricing);

// Social Posts: which OnlySocials accounts this agency may publish to
router.get(   '/organizations/:id/social-accounts',   requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.getSocialAccounts);
router.put(   '/organizations/:id/social-accounts',   requirePlatformAdmin, validate(setSocialAccountsSchema),     platformAdminController.setSocialAccounts);

// AI Assistant per agency (bot persona, rules, auto-reply, knowledge base): Super Admin only.
router.get(   '/organizations/:id/bot-config',                requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.getOrgBotConfig);
router.put(   '/organizations/:id/bot-config',                requirePlatformAdmin, validate(orgBotConfigUpdateSchema),    platformAdminController.updateOrgBotConfig);
router.post(  '/organizations/:id/bot-config/enable',         requirePlatformAdmin, validate(orgBotEnableSchema),          platformAdminController.enableOrgBot);
router.post(  '/organizations/:id/bot-config/disable',        requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.disableOrgBot);
router.put(   '/organizations/:id/bot-config/mode',           requirePlatformAdmin, validate(orgBotModeSchema),            platformAdminController.setOrgBotMode);
router.get(   '/organizations/:id/knowledge-base',            requirePlatformAdmin, validate(orgIdParamSchema),            platformAdminController.listOrgKnowledge);
router.post(  '/organizations/:id/knowledge-base',            requirePlatformAdmin, validate(orgKnowledgeCreateSchema),    platformAdminController.createOrgKnowledge);
router.put(   '/organizations/:id/knowledge-base/:entryId',   requirePlatformAdmin, validate(orgKnowledgeUpdateSchema),    platformAdminController.updateOrgKnowledge);
router.delete('/organizations/:id/knowledge-base/:entryId',   requirePlatformAdmin, validate(orgKnowledgeEntryParamsSchema), platformAdminController.removeOrgKnowledge);

// Audit log
router.get(   '/audit-log',                    requirePlatformAdmin, validate(auditLogQuerySchema),           platformAdminController.listAudit);

export default router;
