import type { HeadingFont } from '@shared/agency-profile/agency-profile.contract';

/** The agency's own theme. A field is null when unset or invalid: that surface keeps Travana's own value. */
export interface PortalTheme {
  /** `#rrggbb` */
  main: string | null;
  button: string | null;
  text: string | null;
  headingFont: HeadingFont | null;
}

export interface PortalSocialLinks {
  facebook: string | null;
  instagram: string | null;
  tiktok: string | null;
  youtube: string | null;
  linkedin: string | null;
  reviews: string | null;
}

export interface PortalLegalLinks {
  termsUrl: string | null;
  privacyUrl: string | null;
  bookingConditionsUrl: string | null;
}

/**
 * Who the answer goes to. "customer" = a signed-in Hub customer or a public quote: includes the emergency number and
 * complaints email. "public" = anyone who knows the agency's slug: never includes them.
 */
export type PortalBrandingAudience = 'customer' | 'public';

/**
 * What the customer portal may know about an agency. This is an allowlist: the
 * service builds it field by field, so nothing else on the organisation row
 * (plan, seats, billing, other settings) can ever reach a customer's browser.
 */
export interface PortalBranding {
  name: string | null;
  logoUrl: string | null;
  iconUrl: string | null;
  /** `#rrggbb`, or null when the agency has none (the portal then uses its neutral navy). */
  brandColor: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoDarkUrl: string | null;
  /** null unless the agency has saved its theme on the Business profile page: Travana's navy and amber then apply. */
  theme: PortalTheme | null;
  /** As the agency typed it, for display. */
  whatsappNumber: string | null;
  /** The same number as wa.me wants it (country code, no +), or null when it cannot be told. */
  whatsappDigits: string | null;
  /** https links only. */
  social: PortalSocialLinks;
  legal: PortalLegalLinks;
  quoteFooter: string | null;
  iata: string | null;
  registeredName: string | null;
  companyNumber: string | null;
  /** "customer" audience only; the keys are absent otherwise. */
  emergencyPhone?: string | null;
  complaintsEmail?: string | null;
  /** Present only when the agency has entered the number. */
  atol?: string;
  abta?: string;
  /** Signed-in variant only: the first name of the customer's active agent. */
  agentName?: string;
  /** Signed-in variant only: the agency's own portal slug (public in its URLs), so the device cache can be matched to it. */
  slug?: string;
}

/** The organisation columns the branding read needs, as stored. */
export interface PortalBrandingOrgRow {
  name: string;
  logoUrl: string | null;
  brandColor: string | null;
  settings: unknown;
}

/** The customer's most recently active, non-test deal owner. */
export interface PortalActiveAgentRow {
  firstName: string | null;
  lastName: string | null;
}
