import { isSignUpBrandColour } from '@shared/agency-profile/brand-theme';
import { HEADING_FONTS, toWhatsappDigits } from '@shared/agency-profile/agency-profile.contract';
import { portalBrandingRepository } from './portal-branding.repository';
import { normalizeOrgSlug } from './portal-org-slug';
import type {
  PortalActiveAgentRow,
  PortalBranding,
  PortalBrandingAudience,
  PortalBrandingOrgRow,
  PortalLegalLinks,
  PortalSocialLinks,
  PortalTheme,
} from './portal-branding.types';

/** What an unknown, inactive or malformed agency gets: the same shape, nothing in it. */
export function neutralBranding(): PortalBranding {
  return {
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
    social: socialLinks({}),
    legal: legalLinks({}),
    quoteFooter: null,
    iata: null,
    registeredName: null,
    companyNumber: null,
  };
}

const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Only absolute http(s) URLs or site-relative paths: never javascript: or data: URLs. */
function safeUrl(value: unknown): string | null {
  const url = text(value, 2000);
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//'))) return url;
  return null;
}

/** Links out to other sites: https only. An over-long one is dropped rather than cut. */
function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  return url.length <= 500 && /^https:\/\//i.test(url) ? url : null;
}

function hexColour(value: unknown): string | null {
  const colour = typeof value === 'string' ? value.trim() : '';
  return HEX_COLOUR.test(colour) ? colour.toLowerCase() : null;
}

function socialLinks(social: Record<string, unknown>): PortalSocialLinks {
  return {
    facebook: httpsUrl(social.facebook),
    instagram: httpsUrl(social.instagram),
    tiktok: httpsUrl(social.tiktok),
    youtube: httpsUrl(social.youtube),
    linkedin: httpsUrl(social.linkedin),
    reviews: httpsUrl(social.reviews),
  };
}

function legalLinks(legal: Record<string, unknown>): PortalLegalLinks {
  return {
    termsUrl: httpsUrl(legal.termsUrl),
    privacyUrl: httpsUrl(legal.privacyUrl),
    bookingConditionsUrl: httpsUrl(legal.bookingConditionsUrl),
  };
}

function theme(brandColor: unknown, branding: Record<string, unknown>): PortalTheme | null {
  if (branding.hubThemeEnabled !== true) return null;
  return {
    // The sign-up blue was never chosen: the Hub keeps its own main colour.
    main: isSignUpBrandColour(brandColor) ? null : hexColour(brandColor),
    button: hexColour(branding.buttonColor),
    text: hexColour(branding.textColor),
    headingFont: HEADING_FONTS.find((f) => f === branding.headingFont) ?? null,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Builds the response field by field (allowlist). Never spreads the organisation row or its settings. */
export function toPortalBranding(
  org: PortalBrandingOrgRow,
  { audience = 'public', agent }: { audience?: PortalBrandingAudience; agent?: PortalActiveAgentRow } = {},
): PortalBranding {
  const settings = asRecord(org.settings);
  const profile = asRecord(settings.profile);
  const branding = asRecord(settings.branding);
  const whatsappNumber = text(profile.whatsappNumber, 40);

  const address = ['addressLine1', 'addressLine2', 'town', 'county', 'postcode']
    .map((key) => text(profile[key], 200))
    .filter((part): part is string => part !== null)
    .join(', ');

  const result: PortalBranding = {
    name: text(org.name, 200),
    logoUrl: safeUrl(org.logoUrl),
    iconUrl: safeUrl(branding.iconUrl),
    brandColor: hexColour(org.brandColor),
    phone: text(profile.phone, 40),
    email: text(profile.email, 200),
    address: address || null,
    logoDarkUrl: safeUrl(branding.logoDarkUrl),
    theme: theme(org.brandColor, branding),
    whatsappNumber,
    whatsappDigits: toWhatsappDigits(whatsappNumber),
    social: socialLinks(asRecord(settings.social)),
    legal: legalLinks(asRecord(settings.legal)),
    quoteFooter: text(asRecord(settings.legal).quoteFooter, 500),
    iata: text(profile.iata, 40),
    registeredName: text(profile.registeredName, 200),
    companyNumber: text(profile.companyNumber, 40),
  };

  if (audience === 'customer') {
    result.emergencyPhone = text(profile.emergencyPhone, 40);
    result.complaintsEmail = text(profile.complaintsEmail, 200);
  }

  const atol = text(profile.atol, 40);
  if (atol) result.atol = atol;
  const abta = text(profile.abta, 40);
  if (abta) result.abta = abta;

  const agentName = agent?.firstName?.trim();
  if (agentName) result.agentName = agentName.slice(0, 100);

  return result;
}

export const portalBrandingService = {
  /** Public, for the login screen. Unknown, inactive or malformed slug → neutral default, never an error. */
  async getForSlug(rawSlug: string): Promise<PortalBranding> {
    const slug = normalizeOrgSlug(rawSlug);
    if (!slug) return neutralBranding();
    const org = await portalBrandingRepository.findActiveBySlug(slug);
    return org ? toPortalBranding(org, { audience: 'public' }) : neutralBranding();
  },

  /** Signed-in customer's own agency, with the name of their active agent. */
  async getForClient(clientId: string): Promise<PortalBranding> {
    const found = await portalBrandingRepository.findForClient(clientId);
    if (!found) return neutralBranding();
    const agent = await portalBrandingRepository.findActiveAgentForClient(clientId, found.orgId);
    return { ...toPortalBranding(found.org, { audience: 'customer', agent }), slug: found.slug };
  },
};
