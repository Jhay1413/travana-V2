import { z } from "zod";
import { looksLikePhoneHandle, normalizePhoneNumber } from "../phone";
import { hasProtocol, websiteSchema } from "../website-url";

/**
 * Business profile and branding: what GET / PATCH /api/v2/agency-profile carry.
 * name, slug, brandColor and logoUrl are organization columns; everything under
 * `settings` lives in organization.settings (jsonb), one object per section.
 */

export const HEADING_FONTS = ["poppins", "inter", "montserrat", "playfair-display"] as const;
export type HeadingFont = (typeof HEADING_FONTS)[number];

export const AGENCY_IMAGE_SLOTS = ["logo", "logoDark", "icon", "emailHeader", "shareImage", "badge"] as const;
export const agencyImageSlotSchema = z.enum(AGENCY_IMAGE_SLOTS);
export type AgencyImageSlot = z.infer<typeof agencyImageSlotSchema>;

/** A field that may be cleared: strings are trimmed and blank becomes null. Absent stays absent. */
function clearable<T extends z.ZodTypeAny>(schema: T) {
  return z
    .preprocess((v) => {
      if (typeof v !== "string") return v;
      const trimmed = v.trim();
      return trimmed === "" ? null : trimmed;
    }, schema.nullable())
    .optional();
}

const text = (max: number) => clearable(z.string().max(max));

/** Wording that is printed as it is: no markup. */
const plainText = (max: number) =>
  clearable(z.string().max(max).refine((v) => !/<\/?[a-z!]/i.test(v), "Use plain text only"));

const email = clearable(z.string().max(200).email("Enter a valid email address"));
const website = clearable(websiteSchema);
const httpsUrl = clearable(
  z.string().max(500).refine((v) => hasProtocol(v, ["https:"]), "Enter a link starting with https://"),
);
const hexColour = clearable(z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a 6-digit hex, for example #2D4262"));

/**
 * Which URLs are allowed is a server rule (the agency's own uploads only). No length limit here:
 * a logo saved before uploads existed is a long data: URL that must be able to pass back unchanged.
 */
const imageUrl = clearable(z.string());

const companyNumber = z
  .preprocess((v) => {
    if (typeof v !== "string") return v;
    const compact = v.replace(/\s+/g, "").toUpperCase();
    return compact === "" ? null : compact;
  }, z.string().regex(/^[A-Z0-9]{8}$/, "A company number is 8 letters or digits, for example 01234567").nullable())
  .optional();

export const agencyProfileSectionSchema = z
  .object({
    phone: text(40),
    email,
    website,
    addressLine1: text(200),
    addressLine2: text(200),
    town: text(100),
    county: text(100),
    postcode: text(20),
    atol: text(40),
    abta: text(40),
    registeredName: text(200),
    companyNumber,
    vatNumber: text(40),
    tradingSince: clearable(z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, "Trading since must be a year, for example 2012")),
    tagline: text(120),
    about: text(1000),
    iata: text(40),
    insuranceProvider: text(200),
    whatsappNumber: clearable(z.string().max(40).refine(looksLikePhoneHandle, "Enter a valid WhatsApp number")),
    emergencyPhone: text(40),
    complaintsEmail: email,
  })
  .strict();

export const agencyBrandingSectionSchema = z
  .object({
    iconUrl: imageUrl,
    logoDarkUrl: imageUrl,
    emailHeaderUrl: imageUrl,
    shareImageUrl: imageUrl,
    badgeUrl: imageUrl,
    buttonColor: hexColour,
    textColor: hexColour,
    headingFont: clearable(z.enum(HEADING_FONTS)),
    /** Set by the server on a branding save; a value sent by the client is overwritten. */
    hubThemeEnabled: z.boolean().optional(),
  })
  .strict();

export const agencySocialSectionSchema = z
  .object({
    facebook: httpsUrl,
    instagram: httpsUrl,
    tiktok: httpsUrl,
    youtube: httpsUrl,
    linkedin: httpsUrl,
    reviews: httpsUrl,
  })
  .strict();

export const agencyLegalSectionSchema = z
  .object({
    termsUrl: httpsUrl,
    privacyUrl: httpsUrl,
    bookingConditionsUrl: httpsUrl,
    quoteFooter: plainText(500),
    emailSignOff: plainText(500),
  })
  .strict();

export const agencyProfilePatchSchema = z
  .object({
    name: z.string().trim().min(1, "Trading name is required").max(200).optional(),
    slug: z.string().min(3).max(40).regex(/^[a-z0-9-]+$/, "Slug must be lowercase, numbers and hyphens").optional(),
    brandColor: hexColour,
    logoUrl: imageUrl,
    settings: z
      .object({
        profile: agencyProfileSectionSchema.optional(),
        branding: agencyBrandingSectionSchema.optional(),
        social: agencySocialSectionSchema.optional(),
        legal: agencyLegalSectionSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type AgencyProfilePatch = z.infer<typeof agencyProfilePatchSchema>;

export const AGENCY_SETTINGS_SECTIONS = ["profile", "branding", "social", "legal"] as const;
export type AgencySettingsSection = (typeof AGENCY_SETTINGS_SECTIONS)[number];

export type AgencyProfileFields = Record<keyof z.infer<typeof agencyProfileSectionSchema>, string | null>;
export type AgencyBrandingFields = Record<
  Exclude<keyof z.infer<typeof agencyBrandingSectionSchema>, "headingFont" | "hubThemeEnabled">,
  string | null
> & { headingFont: HeadingFont | null; hubThemeEnabled: boolean };
export type AgencySocialFields = Record<keyof z.infer<typeof agencySocialSectionSchema>, string | null>;
export type AgencyLegalFields = Record<keyof z.infer<typeof agencyLegalSectionSchema>, string | null>;

/** The stored form, every key present (null when not set). */
export interface AgencyProfileData {
  name: string;
  slug: string;
  brandColor: string | null;
  logoUrl: string | null;
  settings: {
    profile: AgencyProfileFields;
    branding: AgencyBrandingFields;
    social: AgencySocialFields;
    legal: AgencyLegalFields;
  };
}

/** The number as wa.me wants it (digits with country code, no +), or null when it cannot be told. */
export function toWhatsappDigits(value: string | null | undefined): string | null {
  const uk = normalizePhoneNumber(value);
  if (uk) return `44${uk.slice(1)}`;
  const raw = (value ?? "").trim();
  if (!looksLikePhoneHandle(raw)) return null;
  if (raw.startsWith("+")) return raw.replace(/\(0\)/, "").replace(/\D/g, "");
  if (raw.startsWith("00")) return raw.replace(/\D/g, "").slice(2);
  return null;
}
