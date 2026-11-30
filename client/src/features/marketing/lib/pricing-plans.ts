export type PlanId = "single" | "agency" | "platinum";
export type PlanTone = "light" | "popular" | "dark";
/** How a feature line is drawn: a plain bold lead-in, a tick, or the orange tick used for "The Hub ...". */
export type PlanFeatureKind = "lead" | "check" | "hub";

export interface PlanFeature {
  kind: PlanFeatureKind;
  text: string;
}

export interface Plan {
  id: PlanId;
  name: string;
  /** Pounds per month. */
  price: number;
  tone: PlanTone;
  mostPopular: boolean;
  /** The one-line description on the Home teaser. */
  homeBlurb: string;
  /** The one-line description on the Pricing cards. */
  pricingBlurb: string;
  users: string;
  cta: string;
  features: readonly PlanFeature[];
}

export const PLANS: readonly Plan[] = [
  {
    id: "single",
    name: "Single Agent",
    price: 69,
    tone: "light",
    mostPopular: false,
    homeBlurb: "For homeworkers and solo agents running their own book.",
    pricingBlurb: "For homeworkers and solo agents running their own book.",
    users: "1 user",
    cta: "Start with Single Agent",
    features: [
      { kind: "check", text: "Live dashboard & 12-month forecast" },
      { kind: "check", text: "Clients & enquiry pipeline" },
      { kind: "check", text: "Quotes with Chrome import" },
      { kind: "check", text: "Tickets, balances & reminders" },
      { kind: "check", text: "Customer Hub client app" },
      { kind: "check", text: "Referrers" },
      { kind: "hub", text: "The Hub included" },
    ],
  },
  {
    id: "agency",
    name: "Agency",
    price: 169,
    tone: "popular",
    mostPopular: true,
    homeBlurb: "For shops and teams who want everyone in one system.",
    pricingBlurb: "For shops and teams who want everyone in one system.",
    users: "Up to [X] users",
    cta: "Start with Agency",
    features: [
      { kind: "lead", text: "Everything in Single Agent, plus:" },
      { kind: "check", text: "Teams & roles" },
      { kind: "check", text: "Targets & agent leaderboards" },
      { kind: "check", text: "Shared inbox with assignment" },
      { kind: "check", text: "Admin dashboard & Travana Score" },
      { kind: "check", text: "Client app in your agency's branding" },
      { kind: "hub", text: "The Hub for every agent" },
    ],
  },
  {
    id: "platinum",
    name: "Agency Platinum",
    price: 199,
    tone: "dark",
    mostPopular: false,
    homeBlurb: "For growing agencies who want their own brand everywhere.",
    pricingBlurb: "For growing agencies who want AI and their own brand everywhere.",
    users: "[Unlimited] users",
    cta: "Start with Platinum",
    features: [
      { kind: "lead", text: "Everything in Agency, plus:" },
      { kind: "check", text: "Travana AI drafting assistant" },
      { kind: "check", text: "Client app on your own domain" },
      { kind: "check", text: "Multi-branch reporting" },
      { kind: "check", text: "Dedicated onboarding & data import" },
      { kind: "check", text: "Priority support" },
      { kind: "hub", text: "The Hub for every agent" },
    ],
  },
];

export function formatPlanPrice(plan: Plan): string {
  return `£${plan.price}`;
}

export interface CompareRow {
  feature: string;
  /** Single Agent, Agency, Agency Platinum. */
  cells: readonly [string, string, string];
}

/** The en dash the design uses for "not included". */
export const NOT_INCLUDED = "–";

export const COMPARE_ROWS: readonly CompareRow[] = [
  { feature: "Users", cells: ["1", "Up to [X]", "[Unlimited]"] },
  { feature: "Dashboard, sales & profit per booking", cells: ["✓", "✓", "✓"] },
  { feature: "12-month income forecast", cells: ["✓", "✓", "✓"] },
  { feature: "Clients, pipeline & quotes", cells: ["✓", "✓", "✓"] },
  { feature: "One-click Chrome quote import", cells: ["✓", "✓", "✓"] },
  { feature: "Tickets, balances & reminders", cells: ["✓", "✓", "✓"] },
  { feature: "Tour operator directory", cells: ["✓", "✓", "✓"] },
  { feature: "Customer Hub client app", cells: ["Travana branded", "Your branding", "Your own domain"] },
  { feature: "Referrers", cells: ["✓", "✓", "✓"] },
  { feature: "Teams, roles & shared inbox", cells: [NOT_INCLUDED, "✓", "✓"] },
  { feature: "Targets & leaderboards", cells: [NOT_INCLUDED, "✓", "✓"] },
  { feature: "Admin dashboard & Travana Score", cells: [NOT_INCLUDED, "✓", "✓"] },
  { feature: "Travana AI drafting assistant", cells: [NOT_INCLUDED, NOT_INCLUDED, "✓"] },
  { feature: "Multi-branch reporting", cells: [NOT_INCLUDED, NOT_INCLUDED, "✓"] },
  { feature: "Onboarding", cells: ["Self-serve", "Guided", "Dedicated"] },
  { feature: "The Hub for every user", cells: ["✓", "✓", "✓"] },
];
