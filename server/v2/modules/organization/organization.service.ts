import { AppError } from '../../utils/error-handler';
import { organizationRepository } from './organization.repository';
import { orgTourOperatorRepository } from '../tour-operator/org-tour-operator.repository';
import { tourOperatorCommissionSeed } from '@shared/tour-operator-seed';
import { requireAssignablePlan } from '../plan/plan-assignment.service';
import type { InsertOrganization } from '@shared/schema';
import { isStoredProxyUrl } from '../../utils/image-storage';
import { ownBrandingKey } from '../agency-profile/agency-profile.images';
import { activityLogService } from '../activity-log/activity-log.service';
import { sendsevenProvisioningService } from '../conversation-integration/sendseven-provisioning.service';

type OrgUpdate = Partial<InsertOrganization>;

/** Settings sections written only through /agency-profile, which validates them and merges key by key. */
const AGENCY_PROFILE_SECTIONS = ['profile', 'branding', 'social', 'legal'] as const;

/** One of the app's own image URLs may only be saved when it is this agency's own branding upload. */
function assertOwnLogo(orgId: string, url: unknown): void {
  if (typeof url === 'string' && isStoredProxyUrl(url) && !ownBrandingKey(orgId, url)) {
    throw new AppError('Upload the image here rather than linking to it', 400);
  }
}

type SettingsSections = [string, Record<string, unknown>][];

/**
 * Splits a settings patch: object sections are merged key by key, everything else replaces its top-level key.
 * `onboarding` and `messaging` are server-owned (written only by their own flows), so a stale copy from a
 * client's cached settings is dropped.
 */
function splitSettings(settings: Record<string, unknown>): { scalars: Record<string, unknown>; sections: SettingsSections } {
  if (AGENCY_PROFILE_SECTIONS.some((key) => settings[key] !== undefined)) {
    throw new AppError('Edit the business profile on the Business profile page', 400);
  }
  const { onboarding: _ignored, messaging: _ignoredMessaging, ...rest } = settings;
  const scalars: Record<string, unknown> = {};
  const sections: SettingsSections = [];
  for (const [key, value] of Object.entries(rest)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) sections.push([key, value as Record<string, unknown>]);
    else scalars[key] = value;
  }
  return { scalars, sections };
}

/** Writes the columns and the settings, all or nothing. */
async function writeOrganization(id: string, data: OrgUpdate, sections: SettingsSections) {
  if (sections.length === 0) return organizationRepository.update(id, data);
  return organizationRepository.transaction(async (tx) => {
    for (const [section, patch] of sections) await organizationRepository.mergeSettingsSection(id, section, patch, tx);
    return organizationRepository.update(id, data, tx);
  });
}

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
    const created = await orgTourOperatorRepository.transaction(async (tx) => {
      const org = await organizationRepository.create(data, tx);
      await orgTourOperatorRepository.linkSeedOperators(org.id, tourOperatorCommissionSeed, null, tx);
      return org;
    });
    // After the commit, in the background: the agency's messaging workspace (a failure is logged, never thrown).
    sendsevenProvisioningService.provisionForOrgSafe(created.id);
    return created;
  },

  async update(id: string, data: OrgUpdate) {
    assertOwnLogo(id, data.logoUrl);
    const fields = Object.keys(data);

    if (data.slug) {
      const existing = await organizationRepository.findBySlug(data.slug);
      if (existing && existing.id !== id) {
        throw new AppError('That agency URL is already taken', 409);
      }
    }

    let sections: SettingsSections = [];
    if (data.settings && typeof data.settings === 'object') {
      const split = splitSettings(data.settings as Record<string, unknown>);
      sections = split.sections;
      const { settings: _settings, ...columns } = data;
      data = Object.keys(split.scalars).length > 0 ? { ...columns, settings: split.scalars } : columns;
    }

    // The plan decides the seat allowance: a plan change copies plans.seatLimit onto the org
    // (null = unlimited). An explicit seatLimit (platform admin) is kept as given.
    // The code must exist in the plans table (and be active) whoever sets it.
    if (data.plan) {
      const plan = await requireAssignablePlan(data.plan);
      if (data.seatLimit === undefined) data = { ...data, seatLimit: plan.seatLimit };
    }

    const org = await writeOrganization(id, data, sections);
    if (!org) throw new AppError('Organization not found', 404);
    activityLogService.recordFromRequest(
      { action: 'settings.agency.update', entityType: 'organization', entityId: id, entityLabel: org.name, summary: 'Edited the agency profile', metadata: { fields } },
      { orgId: id },
    );
    return org;
  },

  async remove(id: string) {
    await organizationRepository.remove(id);
  },
};
