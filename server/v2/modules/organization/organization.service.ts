import { AppError } from '../../utils/error-handler';
import { organizationRepository } from './organization.repository';
import { orgTourOperatorRepository } from '../tour-operator/org-tour-operator.repository';
import { tourOperatorCommissionSeed } from '@shared/tour-operator-seed';
import { requireAssignablePlan } from '../plan/plan-assignment.service';
import type { InsertOrganization } from '@shared/schema';
import { activityLogService } from '../activity-log/activity-log.service';

type OrgUpdate = Partial<InsertOrganization>;

export const organizationService = {
  async list() {
    return organizationRepository.findAll();
  },

  async getById(id: string) {
    const org = await organizationRepository.findById(id);
    if (!org) throw new AppError('Organization not found', 404);
    return org;
  },

  async create(data: InsertOrganization) {
    if (data.plan) await requireAssignablePlan(data.plan);
    // A new org is linked to the seed tour operators at their seed commission, atomically.
    return orgTourOperatorRepository.transaction(async (tx) => {
      const org = await organizationRepository.create(data, tx);
      await orgTourOperatorRepository.linkSeedOperators(org.id, tourOperatorCommissionSeed, null, tx);
      return org;
    });
  },

  async update(id: string, data: OrgUpdate) {
    if (data.slug) {
      const existing = await organizationRepository.findBySlug(data.slug);
      if (existing && existing.id !== id) {
        throw new AppError('That agency URL is already taken', 409);
      }
    }

    // data.settings is passed as a patch; the repository merges it atomically in SQL.
    // `onboarding` is server-owned (written only via mergeSettingsSection); a stale copy from a
    // client's cached settings must never overwrite it. `messaging` (the automatic-message channel) is
    // likewise server-owned: it is changed only through /customer-messaging/settings, by managers.
    if (data.settings && typeof data.settings === 'object') {
      const { onboarding: _ignored, messaging: _ignoredMessaging, ...rest } = data.settings as Record<string, unknown>;
      data = { ...data, settings: rest };
    }

    // The plan decides the seat allowance: a plan change copies plans.seatLimit onto the org
    // (null = unlimited). An explicit seatLimit (platform admin) is kept as given.
    // The code must exist in the plans table (and be active) whoever sets it.
    if (data.plan) {
      const plan = await requireAssignablePlan(data.plan);
      if (data.seatLimit === undefined) data = { ...data, seatLimit: plan.seatLimit };
    }

    const org = await organizationRepository.update(id, data);
    if (!org) throw new AppError('Organization not found', 404);
    activityLogService.recordFromRequest(
      { action: 'settings.agency.update', entityType: 'organization', entityId: id, entityLabel: org.name, summary: 'Edited the agency profile', metadata: { fields: Object.keys(data) } },
      { orgId: id },
    );
    return org;
  },

  async remove(id: string) {
    await organizationRepository.remove(id);
  },
};
