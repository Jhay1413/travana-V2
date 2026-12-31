import { HEADING_FONTS, type HeadingFont } from "@shared/agency-profile/agency-profile.contract";
import { normalizeOrgSlug } from "@/lib/portal-org-slug";

/** The agency's own theme. A field is null when unset or invalid: the portal keeps its own value there. */
export interface PortalTheme {
  /** `#rrggbb` */
  main: string | null;
  button: string | null;
  text: string | null;
  headingFont: HeadingFont | null;
}

export const SOCIAL_KEYS = ["facebook", "instagram", "tiktok", "youtube", "linkedin", "reviews"] as const;
export type PortalSocialLinks = Record<(typeof SOCIAL_KEYS)[number], string | null>;

export interface PortalLegalLinks {
  termsUrl: string | null;
  privacyUrl: string | null;
  bookingConditionsUrl: string | null;
}

/** What the server tells the portal about an agency (see server portal-branding.types.ts). */
export interface PortalBranding {
  name: string | null;
  logoUrl: string | null;
  iconUrl: string | null;
  brandColor: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoDarkUrl: string | null;
  /** null = Travana's default look. */
  theme: PortalTheme | null;
  whatsappNumber: string | null;
  /** The number as wa.me wants it (country code, no +). */
  whatsappDigits: string | null;
  social: PortalSocialLinks;
  legal: PortalLegalLinks;
  quoteFooter: string | null;
  iata: string | null;
  registeredName: string | null;
  companyNumber: string | null;
  /** Signed-in Hub and public quote only. */
  emergencyPhone?: string;
  complaintsEmail?: string;
  atol?: string;
  abta?: string;
  /** Signed-in variant only. */
  agentName?: string;
  /** Signed-in variant only: the agency's portal slug, so the device cache can be matched to the agency. */
  slug?: string;
}

/** What the portal shows when it knows nothing about the agency. */
export const NEUTRAL_BRANDING: PortalBranding = {
  name: null,
  logoUrl: null,
  iconUrl: null,
  brandColor: null,
  phone: null,
  email: null,
  address: null,
  logoDarkUrl: null,
  theme: null,
  whatsappNumber: null,
  whatsappDigits: null,
  social: { facebook: null, instagram: null, tiktok: null, youtube: null, linkedin: null, reviews: null },
  legal: { termsUrl: null, privacyUrl: null, bookingConditionsUrl: null },
  quoteFooter: null,
  iata: null,
  registeredName: null,
  companyNumber: null,
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

const record = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Links are only ever followed when they are https. */
const httpsLink = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https:\/\//i.test(s) ? s : null;
};

const hex = (v: unknown): string | null => {
  const s = str(v);
  return s && /^#[0-9a-f]{6}$/i.test(s) ? s : null;
};

function parseTheme(raw: unknown): PortalTheme | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const t = record(raw);
  return {
    main: hex(t.main),
    button: hex(t.button),
    text: hex(t.text),
    headingFont: HEADING_FONTS.find((f) => f === t.headingFont) ?? null,
  };
}

/** Defensive parse of a server response or a cached value: only known keys, only strings. */
export function parseBranding(raw: unknown): PortalBranding {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...NEUTRAL_BRANDING };
  const r = raw as Record<string, unknown>;
  const out: PortalBranding = {
    name: str(r.name),
    logoUrl: str(r.logoUrl),
    iconUrl: str(r.iconUrl),
    brandColor: str(r.brandColor),
    phone: str(r.phone),
    email: str(r.email),
    address: str(r.address),
    logoDarkUrl: str(r.logoDarkUrl),
    theme: parseTheme(r.theme),
    whatsappNumber: str(r.whatsappNumber),
    whatsappDigits: str(r.whatsappDigits),
    social: {
      facebook: httpsLink(record(r.social).facebook),
      instagram: httpsLink(record(r.social).instagram),
      tiktok: httpsLink(record(r.social).tiktok),
      youtube: httpsLink(record(r.social).youtube),
      linkedin: httpsLink(record(r.social).linkedin),
      reviews: httpsLink(record(r.social).reviews),
    },
    legal: {
      termsUrl: httpsLink(record(r.legal).termsUrl),
      privacyUrl: httpsLink(record(r.legal).privacyUrl),
      bookingConditionsUrl: httpsLink(record(r.legal).bookingConditionsUrl),
    },
    quoteFooter: str(r.quoteFooter),
    iata: str(r.iata),
    registeredName: str(r.registeredName),
    companyNumber: str(r.companyNumber),
  };
  const emergencyPhone = str(r.emergencyPhone);
  if (emergencyPhone) out.emergencyPhone = emergencyPhone;
  const complaintsEmail = str(r.complaintsEmail);
  if (complaintsEmail) out.complaintsEmail = complaintsEmail;
  const atol = str(r.atol);
  if (atol) out.atol = atol;
  const abta = str(r.abta);
  if (abta) out.abta = abta;
  const agentName = str(r.agentName);
  if (agentName) out.agentName = agentName;
  const slug = str(r.slug);
  if (slug) out.slug = slug;
  return out;
}

/** True when the response carries nothing the portal could display. */
export function isNeutralBranding(b: PortalBranding): boolean {
  return !b.name && !b.logoUrl && !b.brandColor;
}

// ── Per-device cache, so the next login screen is themed before the network answers ──

export const PORTAL_BRANDING_CACHE_KEY = "portal_branding";

/** The slice of Storage the cache needs (lets tests pass a plain object). */
export interface BrandingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface CachedBranding {
  slug: string | null;
  branding: PortalBranding;
}

/**
 * Writes the branding without the agent's name: it is personal to one customer and the device may be shared.
 * The emergency number and complaints email are left out too: they are for signed-in customers only.
 * The cache is filed under the visit's slug, or (signed in) the slug the server reported for the agency.
 */
export function writeBrandingCache(storage: BrandingStorage, slug: string | null, branding: PortalBranding): void {
  if (isNeutralBranding(branding)) return;
  const { agentName: _agentName, slug: brandingSlug, emergencyPhone: _emergencyPhone, complaintsEmail: _complaintsEmail, ...shared } = branding;
  const value: CachedBranding = { slug: slug ?? brandingSlug ?? null, branding: shared };
  try {
    storage.setItem(PORTAL_BRANDING_CACHE_KEY, JSON.stringify(value));
  } catch {
    // Storage full or blocked: theming just starts neutral next time.
  }
}

/**
 * The cached branding for this slug (or the last one saved when the visit names none), else null.
 * A cache saved for a different or unknown agency is never shown for a visit that names one.
 */
export function readBrandingCache(storage: BrandingStorage, slug: string | null): PortalBranding | null {
  try {
    const raw = storage.getItem(PORTAL_BRANDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedBranding> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const branding = parseBranding(parsed.branding);
    if (isNeutralBranding(branding)) return null;
    const cachedSlug = typeof parsed.slug === "string" ? parsed.slug : null;
    // A visit that names an agency only ever sees a cache saved for that same agency (never an unlabelled one).
    if (slug && cachedSlug !== slug) return null;
    return branding;
  } catch {
    return null;
  }
}

/** The agency slug for this visit: a valid `?org=` wins over the remembered one; junk is ignored. */
export function resolvePortalSlug(search: string, remembered: string | null): string | null {
  const fromUrl = normalizeOrgSlug(new URLSearchParams(search).get("org"));
  return fromUrl ?? normalizeOrgSlug(remembered);
}

/** Name shown in the chrome: the agency's own, else a neutral label (never a fixed company name). */
export function displayName(b: PortalBranding): string {
  return b.name ?? "Your travel agent";
}
