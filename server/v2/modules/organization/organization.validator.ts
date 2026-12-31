import { z } from 'zod';
import { websiteSchema } from '../../utils/website-schema';
import { planCodeSchema } from '@shared/billing/plan.contract';
import { ORG_BRANDING_KEY_PREFIX, s3KeyFromStoredUrl } from '../../utils/image-storage';

/** The app's own proxy URL for an agency brand image (relative, so z.string().url() alone would refuse it). */
function isBrandingProxyUrl(value: string): boolean {
  return !/[&#]/.test(value) && (s3KeyFromStoredUrl(value)?.startsWith(ORG_BRANDING_KEY_PREFIX) ?? false);
}

const DATA_URL_REFUSED = 'Images must be uploaded, not pasted in as data';
const isNotDataUrl = (value: string): boolean => !/^\s*data:/i.test(value);

const billingContactSchema = z.object({
  contactEmail: z.string().email().optional().or(z.literal('')),
  companyName:  z.string().max(200).optional().or(z.literal('')),
  website:      websiteSchema.optional(),
  addressLine1: z.string().max(200).optional().or(z.literal('')),
  addressLine2: z.string().max(200).optional().or(z.literal('')),
  city:         z.string().max(100).optional().or(z.literal('')),
  postalCode:   z.string().max(20).optional().or(z.literal('')),
  country:      z.string().max(100).optional().or(z.literal('')),
  vatNumber:    z.string().max(40).optional().or(z.literal('')),
}).partial();

// profile, branding, social and legal are not accepted: /agency-profile is their only writer.
const orgSettingsSchema = z.object({
  timezone:   z.string().optional(),
  currency:   z.string().length(3).optional(),
  dateFormat: z.string().optional(),
  weekStart:  z.enum(['sunday', 'monday']).optional(),
  billing:    billingContactSchema.optional(),
  // Server-owned: accepted so a stale copy of the settings does not fail, then dropped by the service.
  onboarding: z.unknown().optional(),
  messaging:  z.unknown().optional(),
}).strict();

export const createOrganizationSchema = z.object({
  body: z.object({
    name:        z.string().min(1),
    slug:        z.string().min(3).max(40).regex(/^[a-z0-9-]+$/),
    // Format only: whether the code exists in the plans table is checked by the service.
    plan:        planCodeSchema.optional(),
    brandColor:  z.string().optional(),
    logoUrl:     z.string().url().refine(isNotDataUrl, DATA_URL_REFUSED).optional(),
  }),
});

export const updateOrganizationSchema = z.object({
  body: z.object({
    name:       z.string().min(1).optional(),
    slug:       z.string().min(3).max(40).regex(/^[a-z0-9-]+$/, 'Slug must be lowercase, numbers and hyphens').optional(),
    brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Brand color must be a 6-digit hex').optional(),
    // Cleared, or one of the app's own brand uploads (the service checks it is this agency's).
    logoUrl:    z.string().refine(isBrandingProxyUrl, 'Upload the image rather than linking to it').optional().nullable(),
    settings:   orgSettingsSchema.optional(),
    // seatLimit and isActive are not editable here: seats follow the plan, and
    // activation belongs to the platform admin. The controller only reads the keys above.
    // plan is not editable here: only platform admins change a plan (see the controller).
  }),
});

// ---------------------------------------------------------------------------
// Members (Teams & Roles). User ids are text, never uuids.
// ---------------------------------------------------------------------------

const userIdParam = z.string().min(1, 'User id is required');

const memberRoleEnum = z.enum(
  ['org_admin', 'branch_manager', 'agent', 'homeworker', 'referral_agent', 'social_media_manager'],
  { errorMap: () => ({ message: 'Invalid role' }) },
);

export const memberUserIdParams = z.object({
  params: z.object({ userId: userIdParam }),
});

export const updateMemberRoleSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({ orgRole: memberRoleEnum }),
});

export const setMemberSuspendedSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({
    suspended: z.boolean(),
    notify: z.boolean().optional(),
  }).strict(),
});

export const setMemberSellsSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({ sells: z.boolean() }).strict(),
});

export const assignMemberBranchSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({
    branchId: z.string().uuid('Invalid branch id'),
    orgRole: memberRoleEnum.optional(),
  }),
});

export const unassignMemberBranchSchema = z.object({
  params: z.object({ userId: userIdParam, branchId: z.string().uuid('Invalid branch id') }),
});

const personName = z.string().trim().min(1, 'Name cannot be empty').max(60, 'Name is too long');

export const updateMemberProfileSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({
    firstName: personName.optional(),
    lastName: personName.optional(),
    phoneNumber: z.union([z.literal(''), z.string().regex(/^[+()\d\s-]{7,20}$/, 'Enter a valid phone number')]).optional(),
  }).refine(
    (b) => b.firstName !== undefined || b.lastName !== undefined || b.phoneNumber !== undefined,
    { message: 'Provide at least one field to update' },
  ),
});

export const removeMemberSchema = z.object({
  params: z.object({ userId: userIdParam }),
  body: z.object({
    newOwnerId: z.string().min(1).optional(),
    confirm: z.literal('REMOVE', { errorMap: () => ({ message: 'Type REMOVE to confirm' }) }),
  }),
});

/** `limit` is optional (the service defaults it); when present it must be a whole number 1..50. */
export const teamHistoryQuerySchema = z.object({
  query: z.object({
    limit: z
      .string()
      .regex(/^\d+$/, 'limit must be a whole number')
      .refine((v) => Number(v) >= 1 && Number(v) <= 50, 'limit must be between 1 and 50')
      .optional(),
  }),
});
