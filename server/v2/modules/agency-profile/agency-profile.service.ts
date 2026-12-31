import {
  AGENCY_SETTINGS_SECTIONS,
  agencyBrandingSectionSchema,
  agencyLegalSectionSchema,
  agencyProfilePatchSchema,
  agencyProfileSectionSchema,
  agencySocialSectionSchema,
  HEADING_FONTS,
  type AgencyImageSlot,
  type AgencyProfileData,
  type AgencyProfilePatch,
} from "@shared/agency-profile/agency-profile.contract";
import { profileCompleteness } from "@shared/agency-profile/completeness";
import { AppError } from "../../utils/error-handler";
import { isUniqueViolation } from "../../utils/pg-errors";
import { activityLogService } from "../activity-log/activity-log.service";
import { organizationRepository } from "../organization/organization.repository";
import {
  decodeImageDataUrl,
  discardBrandingImage,
  imageWarnings,
  isImageDataUrl,
  ownBrandingKey,
  prepareImage,
  storeImage,
} from "./agency-profile.images";
import { agencyProfileRepository } from "./agency-profile.repository";
import type { AgencyImageUpload, AgencyProfileResponse, AgencyProfileRow, AgencyProfileWrite } from "./agency-profile.types";

const SLUG_TAKEN = "That agency URL is already taken";
const UNSUPPORTED_IMAGE = "Use a PNG, JPG, WebP or SVG image.";

const BRANDING_IMAGE_KEYS = ["iconUrl", "logoDarkUrl", "emailHeaderUrl", "shareImageUrl", "badgeUrl"] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const stored = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Every key of a section, as stored. Read leniently: values saved before these rules must still load. */
function readSection<K extends string>(shape: Record<K, unknown>, raw: unknown): Record<K, string | null> {
  const source = asRecord(raw);
  const keys = Object.keys(shape) as K[];
  return Object.fromEntries(keys.map((key) => [key, stored(source[key])])) as Record<K, string | null>;
}

function toData(row: AgencyProfileRow): AgencyProfileData {
  const settings = asRecord(row.settings);
  const branding = asRecord(settings.branding);
  return {
    name: row.name,
    slug: row.slug,
    brandColor: stored(row.brandColor),
    logoUrl: stored(row.logoUrl),
    settings: {
      profile: readSection(agencyProfileSectionSchema.shape, settings.profile),
      branding: {
        ...readSection(agencyBrandingSectionSchema.shape, branding),
        headingFont: HEADING_FONTS.find((f) => f === branding.headingFont) ?? null,
        hubThemeEnabled: branding.hubThemeEnabled === true,
      },
      social: readSection(agencySocialSectionSchema.shape, settings.social),
      legal: readSection(agencyLegalSectionSchema.shape, settings.legal),
    },
  };
}

function toResponse(data: AgencyProfileData): AgencyProfileResponse {
  return { ...data, completeness: profileCompleteness(data) };
}

/**
 * An image may only be cleared or point at this agency's own uploads. A logo saved as a data: URL
 * before uploads existed may be sent back as long as it is exactly what is stored now.
 */
function assertOwnImage(orgId: string, field: string, next: string | null | undefined, current: string | null): void {
  if (next === undefined || next === null) return;
  if (next === current && next.startsWith("data:")) return;
  if (!ownBrandingKey(orgId, next)) {
    throw new AppError(`${field}: upload the image here rather than linking to it`, 400);
  }
}

function changedKeys(next: object, current: object): string[] {
  const before = current as Record<string, unknown>;
  return Object.entries(next)
    .filter(([key, value]) => value !== undefined && value !== before[key])
    .map(([key]) => key);
}

/** A change to any of these puts the agency's own theme on the Customer Hub and public quote. */
function themeChanged(patch: AgencyProfilePatch, current: AgencyProfileData): boolean {
  const branding = patch.settings?.branding;
  const before = current.settings.branding;
  const pairs: [string | null | undefined, string | null][] = [
    [patch.brandColor, current.brandColor],
    [branding?.buttonColor, before.buttonColor],
    [branding?.textColor, before.textColor],
    [branding?.headingFont, before.headingFont],
  ];
  // Colours are compared without case: #AABBCC and #aabbcc are the same colour.
  return pairs.some(([next, now]) => next !== undefined && (next?.toLowerCase() ?? null) !== (now?.toLowerCase() ?? null));
}

/** Every image URL the saved profile points at. */
function savedImageUrls(data: AgencyProfileData): string[] {
  return [data.logoUrl, ...BRANDING_IMAGE_KEYS.map((key) => data.settings.branding[key])].filter(
    (url): url is string => url !== null,
  );
}

function isReferenced(orgId: string, key: string, data: AgencyProfileData): boolean {
  return savedImageUrls(data).some((url) => ownBrandingKey(orgId, url) === key);
}

/** Uploads a logo saved as a data: URL before uploads existed. Null (and left as it is) when it cannot be done. */
async function convertLegacyImage(orgId: string, slot: AgencyImageSlot, dataUrl: string): Promise<string | null> {
  try {
    const bytes = decodeImageDataUrl(dataUrl);
    const image = bytes ? await prepareImage(bytes, { allowGif: true }) : null;
    return image ? await storeImage(orgId, slot, image) : null;
  } catch (err) {
    console.warn("[agency-profile] could not convert an old image:", err instanceof Error ? err.message : "error");
    return null;
  }
}

/**
 * When a save sends a stored data: logo or icon back unchanged, swaps it for an uploaded copy.
 * Returns the new URLs so they can be removed again if the save fails.
 */
async function convertLegacyImages(orgId: string, patch: AgencyProfilePatch, current: AgencyProfileData): Promise<string[]> {
  const created: string[] = [];
  if (isImageDataUrl(patch.logoUrl) && patch.logoUrl === current.logoUrl) {
    const url = await convertLegacyImage(orgId, "logo", patch.logoUrl);
    if (url) {
      patch.logoUrl = url;
      created.push(url);
    }
  }
  const branding = patch.settings?.branding;
  if (branding && isImageDataUrl(branding.iconUrl) && branding.iconUrl === current.settings.branding.iconUrl) {
    const url = await convertLegacyImage(orgId, "icon", branding.iconUrl);
    if (url) {
      branding.iconUrl = url;
      created.push(url);
    }
  }
  return created;
}

/** Removes the uploads a save has just replaced or cleared, unless another field still shows them. */
async function removeReplacedImages(orgId: string, before: AgencyProfileData, after: AgencyProfileData): Promise<void> {
  for (const url of new Set(savedImageUrls(before))) {
    const key = ownBrandingKey(orgId, url);
    if (key && !isReferenced(orgId, key, after)) await discardBrandingImage(orgId, url);
  }
}

/** Only what actually differs from the stored values is written and audited. */
function buildWrite(patch: AgencyProfilePatch, current: AgencyProfileData): { write: AgencyProfileWrite; fields: string[] } {
  const settings = patch.settings ?? {};
  // The Customer Hub and public quote use the agency's theme only once it has been changed here.
  // Only the server sets the flag: whatever the client sent is dropped.
  const { hubThemeEnabled: _sent, ...sentBranding } = settings.branding ?? {};
  const branding = { ...sentBranding, ...(themeChanged(patch, current) ? { hubThemeEnabled: true } : {}) };
  const sectionPatches = { ...settings, branding };

  const write: AgencyProfileWrite = { columns: {}, sections: {} };
  const fields: string[] = [];

  const { settings: _settings, ...columns } = patch;
  for (const key of changedKeys(columns, current)) {
    Object.assign(write.columns, { [key]: columns[key as keyof typeof columns] });
    fields.push(key);
  }

  for (const section of AGENCY_SETTINGS_SECTIONS) {
    const next: Record<string, string | boolean | null | undefined> = sectionPatches[section] ?? {};
    const keys = changedKeys(next, current.settings[section]);
    if (keys.length === 0) continue;
    write.sections[section] = Object.fromEntries(keys.map((key) => [key, next[key] ?? null]));
    fields.push(...keys.map((key) => `${section}.${key}`));
  }

  return { write, fields };
}

async function loadData(orgId: string): Promise<AgencyProfileData> {
  const row = await agencyProfileRepository.findByOrgId(orgId);
  if (!row) throw new AppError("Organization not found", 404);
  return toData(row);
}

export const agencyProfileService = {
  async get(orgId: string): Promise<AgencyProfileResponse> {
    return toResponse(await loadData(orgId));
  },

  async update(orgId: string, input: unknown): Promise<AgencyProfileResponse> {
    // validate() does not replace req.body, so the body is parsed again here (trimming, blank = null).
    const parsed = agencyProfilePatchSchema.safeParse(input);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400);
    const patch = parsed.data;
    const current = await loadData(orgId);

    assertOwnImage(orgId, "logoUrl", patch.logoUrl, current.logoUrl);
    for (const key of BRANDING_IMAGE_KEYS) {
      assertOwnImage(orgId, key, patch.settings?.branding?.[key], current.settings.branding[key]);
    }

    if (patch.slug && patch.slug !== current.slug) {
      const existing = await organizationRepository.findBySlug(patch.slug);
      if (existing && existing.id !== orgId) throw new AppError(SLUG_TAKEN, 409);
    }

    const converted = await convertLegacyImages(orgId, patch, current);
    const { write, fields } = buildWrite(patch, current);
    if (fields.length === 0) return toResponse(current);

    try {
      await agencyProfileRepository.save(orgId, write);
    } catch (err) {
      for (const url of converted) await discardBrandingImage(orgId, url);
      // Someone else took the address between the check and the write.
      if (write.columns.slug && isUniqueViolation(err)) throw new AppError(SLUG_TAKEN, 409);
      throw err;
    }

    const saved = await loadData(orgId);
    await removeReplacedImages(orgId, current, saved);
    activityLogService.recordFromRequest(
      { action: "settings.agency.update", entityType: "organization", entityId: orgId, entityLabel: saved.name, summary: "Edited the agency profile", metadata: { fields } },
      { orgId },
    );
    return toResponse(saved);
  },

  /** Stores one image for this agency. The profile is not changed: the page saves the URL with its next PATCH. */
  async uploadImage(orgId: string, slot: AgencyImageSlot, file: { buffer: Buffer } | undefined): Promise<AgencyImageUpload> {
    if (!file) throw new AppError("Choose an image to upload.", 400);
    const image = await prepareImage(file.buffer);
    if (!image) throw new AppError(UNSUPPORTED_IMAGE, 400);
    const url = await storeImage(orgId, slot, image);
    return { url, width: image.width, height: image.height, warnings: imageWarnings(slot, image.width, image.height) };
  },

  /** Removes an upload that was never saved (the page's Discard). */
  async deleteStagedImage(orgId: string, url: string): Promise<void> {
    const key = ownBrandingKey(orgId, url);
    if (!key) throw new AppError("Image not found", 404);
    if (isReferenced(orgId, key, await loadData(orgId))) {
      throw new AppError("That image is saved on your profile, so it cannot be discarded", 400);
    }
    await discardBrandingImage(orgId, url);
  },
};
