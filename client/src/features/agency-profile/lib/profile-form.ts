import {
  agencyProfilePatchSchema,
  HEADING_FONTS,
  type AgencyImageSlot,
  type AgencyProfileData,
  type AgencyProfilePatch,
} from "@shared/agency-profile/agency-profile.contract";
import { DEFAULT_BRAND_COLOURS, isSignUpBrandColour } from "@shared/agency-profile/brand-theme";
import type { ProfileTabId } from "../types";
import { toSocialUrl, type SocialNetwork } from "./social-links";

/**
 * The page's form: one flat record of strings, "" meaning not set. Keys are the PATCH paths
 * ("profile.abta" is settings.profile.abta), so the diff is a straight key-by-key comparison.
 */

const PROFILE_KEYS = [
  "phone", "email", "website", "addressLine1", "addressLine2", "town", "county", "postcode", "atol", "abta",
  "registeredName", "companyNumber", "vatNumber", "tradingSince", "tagline", "about", "iata", "insuranceProvider",
  "whatsappNumber", "emergencyPhone", "complaintsEmail",
] as const satisfies readonly (keyof AgencyProfileData["settings"]["profile"])[];

const BRANDING_KEYS = [
  "iconUrl", "logoDarkUrl", "emailHeaderUrl", "shareImageUrl", "badgeUrl", "buttonColor", "textColor", "headingFont",
] as const satisfies readonly (keyof AgencyProfileData["settings"]["branding"])[];

const SOCIAL_KEYS = [
  "facebook", "instagram", "tiktok", "youtube", "linkedin", "reviews",
] as const satisfies readonly (keyof AgencyProfileData["settings"]["social"])[];

const LEGAL_KEYS = [
  "termsUrl", "privacyUrl", "bookingConditionsUrl", "quoteFooter", "emailSignOff",
] as const satisfies readonly (keyof AgencyProfileData["settings"]["legal"])[];

const SECTIONS = { profile: PROFILE_KEYS, branding: BRANDING_KEYS, social: SOCIAL_KEYS, legal: LEGAL_KEYS } as const;
type Section = keyof typeof SECTIONS;

const COLUMN_KEYS = ["name", "slug", "brandColor", "logoUrl"] as const;

export type ProfileFieldKey =
  | (typeof COLUMN_KEYS)[number]
  | `profile.${(typeof PROFILE_KEYS)[number]}`
  | `branding.${(typeof BRANDING_KEYS)[number]}`
  | `social.${(typeof SOCIAL_KEYS)[number]}`
  | `legal.${(typeof LEGAL_KEYS)[number]}`;

export type ProfileFormState = Record<ProfileFieldKey, string>;

export const IMAGE_SLOT_FIELDS: Record<AgencyImageSlot, ProfileFieldKey> = {
  logo: "logoUrl",
  logoDark: "branding.logoDarkUrl",
  icon: "branding.iconUrl",
  emailHeader: "branding.emailHeaderUrl",
  shareImage: "branding.shareImageUrl",
  badge: "branding.badgeUrl",
};

export const COLOUR_FIELDS = [
  { id: "main", key: "brandColor", label: "Main colour" },
  { id: "button", key: "branding.buttonColor", label: "Button colour" },
  { id: "text", key: "branding.textColor", label: "Text colour" },
] as const satisfies readonly { id: string; key: ProfileFieldKey; label: string }[];

const COLOUR_KEYS: readonly ProfileFieldKey[] = COLOUR_FIELDS.map((c) => c.key);

export function isHexColour(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}

/** What a typed colour code becomes: "#" added, upper case. */
export function normaliseColourInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return (trimmed.startsWith("#") ? trimmed : `#${trimmed}`).toUpperCase();
}

export function normaliseSlugInput(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]/g, "");
}

/** The stored colour when it is a usable code, else `fallback`. */
const storedColour = (value: string, fallback: string): string => (isHexColour(value) ? value : fallback);

/**
 * The saved profile as the form shows it. Unset button and text colours and font show what is used in their
 * place. An unset main colour stays blank, and the sign-up blue counts as unset: nobody chose it.
 */
export function toFormState(data: AgencyProfileData): ProfileFormState {
  const entries: [string, string][] = [
    ["name", data.name],
    ["slug", data.slug],
    ["brandColor", data.brandColor && !isSignUpBrandColour(data.brandColor) ? storedColour(data.brandColor, "") : ""],
    ["logoUrl", data.logoUrl ?? ""],
  ];
  for (const section of Object.keys(SECTIONS) as Section[]) {
    const stored = data.settings[section] as Record<string, unknown>;
    for (const key of SECTIONS[section]) {
      const value = stored[key];
      entries.push([`${section}.${key}`, typeof value === "string" ? value : ""]);
    }
  }
  const form = Object.fromEntries(entries) as ProfileFormState;
  form["branding.buttonColor"] = storedColour(form["branding.buttonColor"], DEFAULT_BRAND_COLOURS.button.toUpperCase());
  form["branding.textColor"] = storedColour(form["branding.textColor"], DEFAULT_BRAND_COLOURS.text.toUpperCase());
  form["branding.headingFont"] ||= HEADING_FONTS[0];
  return form;
}

export function setField(form: ProfileFormState, key: ProfileFieldKey, value: string): ProfileFormState {
  return { ...form, [key]: value };
}

function sameValue(key: ProfileFieldKey, a: string, b: string): boolean {
  if (COLOUR_KEYS.includes(key)) return a.trim().toLowerCase() === b.trim().toLowerCase();
  return a.trim() === b.trim();
}

function changedFields(saved: ProfileFormState, draft: ProfileFormState): ProfileFieldKey[] {
  return (Object.keys(draft) as ProfileFieldKey[]).filter((key) => !sameValue(key, saved[key], draft[key]));
}

export function isDirty(saved: ProfileFormState, draft: ProfileFormState): boolean {
  return changedFields(saved, draft).length > 0;
}

/**
 * The PATCH body: only what changed, blank as null (the name cannot be cleared, so it goes as typed).
 * A social handle goes as its full link, which is all the server accepts.
 */
export function buildPatch(saved: ProfileFormState, draft: ProfileFormState): AgencyProfilePatch {
  const patch: Record<string, unknown> = {};
  const settings: Partial<Record<string, Record<string, string | null>>> = {};
  for (const key of changedFields(saved, draft)) {
    const [head, field] = key.split(".");
    const trimmed = head === "social" ? toSocialUrl(field as SocialNetwork, draft[key]) : draft[key].trim();
    const value = trimmed === "" ? null : trimmed;
    if (field) (settings[head] ??= {})[field] = value;
    else patch[head] = head === "name" || head === "slug" ? trimmed : value;
  }
  if (Object.keys(settings).length > 0) patch.settings = settings;
  return patch as AgencyProfilePatch;
}

/**
 * Takes a newer saved copy without losing edits: a field the user has not touched since
 * `base` follows the server, anything they have changed stays as they left it.
 */
export function rebaseDraft(base: ProfileFormState, draft: ProfileFormState, next: ProfileFormState): ProfileFormState {
  const merged = { ...next };
  for (const key of Object.keys(draft) as ProfileFieldKey[]) {
    if (draft[key] !== base[key]) merged[key] = draft[key];
  }
  return merged;
}

/** The form in the stored shape, for the completeness check. */
export function toProfileData(form: ProfileFormState): AgencyProfileData {
  const section = (name: Section) =>
    Object.fromEntries(SECTIONS[name].map((key) => [key, form[`${name}.${key}` as ProfileFieldKey] || null]));
  return {
    name: form.name,
    slug: form.slug,
    brandColor: form.brandColor || null,
    logoUrl: form.logoUrl || null,
    settings: {
      profile: section("profile") as AgencyProfileData["settings"]["profile"],
      branding: {
        ...(section("branding") as Omit<AgencyProfileData["settings"]["branding"], "headingFont" | "hubThemeEnabled">),
        headingFont: HEADING_FONTS.find((f) => f === form["branding.headingFont"]) ?? null,
        hubThemeEnabled: false,
      },
      social: section("social") as AgencyProfileData["settings"]["social"],
      legal: section("legal") as AgencyProfileData["settings"]["legal"],
    },
  };
}

export interface SaveProblem {
  message: string;
  tab: ProfileTabId;
}

const CONTACT_PROFILE_FIELDS = ["phone", "email", "website", "whatsappNumber", "emergencyPhone", "complaintsEmail"];

function tabForPath(path: (string | number)[]): ProfileTabId {
  const [head, section, field] = path;
  if (head === "brandColor" || head === "logoUrl") return "brand";
  if (head !== "settings") return "details";
  if (section === "branding") return "brand";
  if (section === "social") return "contact";
  if (section === "legal") return "legal";
  return CONTACT_PROFILE_FIELDS.includes(String(field)) ? "contact" : "details";
}

function isInPatch(patch: AgencyProfilePatch, key: ProfileFieldKey): boolean {
  const [head, field] = key.split(".");
  return field ? field in (patch.settings?.[head as Section] ?? {}) : head in patch;
}

/**
 * Why the form cannot be saved, or null: colour codes first (the design's wording), then the server's rules.
 * Only changed colours are checked, so an old stored value never blocks an unrelated save.
 */
export function findSaveProblem(draft: ProfileFormState, patch: AgencyProfilePatch): SaveProblem | null {
  const badColours = COLOUR_FIELDS.filter((c) => isInPatch(patch, c.key) && !isHexColour(draft[c.key]));
  if (badColours.length > 0) {
    return { message: `Check the colour codes: ${badColours.map((c) => c.label.toLowerCase()).join(", ")}.`, tab: "brand" };
  }
  const parsed = agencyProfilePatchSchema.safeParse(patch);
  if (parsed.success) return null;
  const issue = parsed.error.errors[0];
  return { message: issue.message, tab: tabForPath(issue.path) };
}

/**
 * Sorts this visit's uploads after a save or a discard: `discard` is in neither the saved profile nor the
 * draft and can be removed from storage; `staged` is only in the draft, so it is still waiting to be saved.
 */
export function settleUploads(
  uploads: readonly string[],
  saved: ProfileFormState,
  draft: ProfileFormState,
): { discard: string[]; staged: string[] } {
  const inSaved = new Set(Object.values(saved));
  const inDraft = new Set(Object.values(draft));
  const unsaved = uploads.filter((url) => !inSaved.has(url));
  return { discard: unsaved.filter((url) => !inDraft.has(url)), staged: unsaved.filter((url) => inDraft.has(url)) };
}
