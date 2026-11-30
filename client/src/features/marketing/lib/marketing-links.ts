/**
 * Every link target on the marketing pages, in one place. The design links to pages that are not built yet
 * (The Hub for agents / operators, Join); those point at the nearest existing target, so each is a one-line change later.
 */

/** Element ids the in-page links scroll to. */
export const STORY_ANCHOR_ID = "story";
export const HUB_ANCHOR_ID = "hub";
export const OPERATORS_ANCHOR_ID = "operators";

/** Where the design's Join.dc.html buttons go until a dedicated join page exists: the agency sign-up page. */
const JOIN_TARGET = "/signup";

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
  /** Join.dc.html: "Join The Hub free". */
  joinHub: JOIN_TARGET,
  /** Join.dc.html: "Book a demo" / "Book a platform demo". */
  bookDemo: JOIN_TARGET,
  /** Join.dc.html: "Start with ..." buttons on the pricing cards. */
  startPlan: JOIN_TARGET,
  /** The sign-in page's "Start your agency" link. */
  startAgency: JOIN_TARGET,
  /** HubAgents.dc.html: Home's "The Hub preview" section. */
  hubAgents: `/#${HUB_ANCHOR_ID}`,
  /** HubOperators.dc.html: Home's tour operators band. */
  hubOperators: `/#${OPERATORS_ANCHOR_ID}`,
  /** Footer placeholders, as in the design. */
  contact: "#",
  privacy: "#",
} as const;

export type MarketingLinkKey = keyof typeof MARKETING_LINKS;

/** The logo mark the design references as /_blob/7b27ea46b0b29e11334a26f0e5774640. */
export const MARKETING_LOGO_SRC = "/travana-mark.png";
