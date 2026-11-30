/**
 * Every link target on the marketing pages, in one place. The design's Join page is not built, so the platform's
 * Join buttons point at the agency sign-up page; The Hub links go to the Hub's own site.
 */

/** Element ids the in-page links scroll to. */
export const STORY_ANCHOR_ID = "story";
export const HUB_ANCHOR_ID = "hub";
export const OPERATORS_ANCHOR_ID = "operators";

/** Where the design's Join.dc.html buttons go until a dedicated join page exists: the agency sign-up page. */
const JOIN_TARGET = "/signup";

/**
 * The Hub is its own site, so every Hub link leaves this app (30 Nov, on request).
 * This is the Hub's dev address: change it here when the Hub gets its live address.
 */
export const HUB_SITE_URL = "https://dev.thehub.travana.app/";

/** True for a link to another site, which must be a plain link and not go through the in-app router. */
export function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

export const MARKETING_LINKS = {
  /** Main.dc.html */
  home: "/",
  /** Platform.dc.html */
  platform: "/platform",
  /** Pricing.dc.html */
  pricing: "/pricing",
  /** Main.dc.html#story */
  story: `/#${STORY_ANCHOR_ID}`,
  /** The "Log in" link: the staff sign-in page. */
  login: "/login",
  /** Join.dc.html: "Join The Hub free": the Hub's own site. */
  joinHub: HUB_SITE_URL,
  /** Join.dc.html: "Book a demo" / "Book a platform demo". */
  bookDemo: JOIN_TARGET,
  /** Join.dc.html: "Start with ..." buttons on the pricing cards. */
  startPlan: JOIN_TARGET,
  /** The sign-in page's "Start your agency" link. */
  startAgency: JOIN_TARGET,
  /** The header's Platform "Agents" link: stays on this site, at Home's Hub section. */
  agentsSection: `/#${HUB_ANCHOR_ID}`,
  /** HubAgents.dc.html: the Hub's own site. */
  hubAgents: HUB_SITE_URL,
  /** HubOperators.dc.html: the Hub's own site. */
  hubOperators: HUB_SITE_URL,
  /** Footer placeholders, as in the design. */
  contact: "#",
  privacy: "#",
} as const;

export type MarketingLinkKey = keyof typeof MARKETING_LINKS;

/** The logo mark the design references as /_blob/7b27ea46b0b29e11334a26f0e5774640. */
export const MARKETING_LOGO_SRC = "/travana-mark.png";
