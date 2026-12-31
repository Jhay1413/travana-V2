import { HEADING_FONTS, type HeadingFont } from "@shared/agency-profile/agency-profile.contract";
import { buildBrandTheme } from "@shared/agency-profile/brand-theme";
import type { ProfileFieldKey, ProfileFormState } from "./profile-form";

/** What the live preview shows, worked out from the unsaved form. */

export type PreviewMode = "hub" | "quote" | "email";

export const PREVIEW_MODES: readonly { id: PreviewMode; label: string }[] = [
  { id: "hub", label: "Customer Hub" },
  { id: "quote", label: "Quote" },
  { id: "email", label: "Email" },
];

const FALLBACK_NAME = "Your business";
const NO_SOCIALS = "Add your social links to show them here";

export const HEADING_FONT_FAMILIES: Record<HeadingFont, string> = {
  poppins: "Poppins",
  inter: "Inter",
  montserrat: "Montserrat",
  "playfair-display": "Playfair Display",
};

const SOCIAL_LABELS = [
  ["social.facebook", "Facebook"],
  ["social.instagram", "Instagram"],
  ["social.tiktok", "TikTok"],
  ["social.youtube", "YouTube"],
] as const satisfies readonly (readonly [ProfileFieldKey, string])[];

export interface PreviewView {
  name: string;
  headingFont: HeadingFont | null;
  /** CSS font-family for the mock screens; undefined keeps the app's font. */
  fontFamily: string | undefined;
  main: string;
  onMain: string;
  button: string;
  onButton: string;
  text: string;
  /** "" when there is no logo at all. Each falls back to the other logo. */
  logo: string;
  logoDark: string;
  icon: string;
  banner: string;
  phone: string;
  email: string;
  website: string;
  footer: string;
  badges: string[];
  quoteSmallPrint: string;
  signOff: string;
  socials: string;
}

export function toPreviewView(form: ProfileFormState): PreviewView {
  const value = (key: ProfileFieldKey) => form[key].trim();
  const theme = buildBrandTheme({
    main: form.brandColor,
    button: form["branding.buttonColor"],
    text: form["branding.textColor"],
    headingFont: form["branding.headingFont"],
  });
  const headingFont = HEADING_FONTS.find((f) => f === theme.headingFont) ?? null;
  const logo = value("logoUrl");
  const logoDark = value("branding.logoDarkUrl");
  const companyNumber = value("profile.companyNumber");
  const abta = value("profile.abta");
  const atol = value("profile.atol");
  const terms = value("legal.termsUrl");
  const socials = SOCIAL_LABELS.filter(([key]) => value(key)).map(([, label]) => label);

  return {
    name: value("name") || FALLBACK_NAME,
    headingFont,
    fontFamily: headingFont ? `'${HEADING_FONT_FAMILIES[headingFont]}', sans-serif` : undefined,
    main: theme.main.hex,
    onMain: theme.mainForeground.hex,
    button: theme.button.hex,
    onButton: theme.buttonForeground.hex,
    text: theme.text.hex,
    logo: logo || logoDark,
    logoDark: logoDark || logo,
    icon: value("branding.iconUrl"),
    banner: value("branding.emailHeaderUrl"),
    phone: value("profile.phone"),
    email: value("profile.email"),
    website: value("profile.website"),
    footer: [
      value("profile.registeredName"),
      companyNumber ? `Company ${companyNumber}` : "",
      abta ? `ABTA ${abta}` : "ABTA [number]",
      atol ? `ATOL ${atol}` : "ATOL [number]",
    ]
      .filter(Boolean)
      .join(" · "),
    badges: [abta ? `ABTA ${abta}` : "ABTA", atol ? `ATOL ${atol}` : "ATOL"],
    quoteSmallPrint: [value("legal.quoteFooter"), terms ? `Terms: ${terms}` : ""].filter(Boolean).join(" "),
    signOff: value("legal.emailSignOff"),
    socials: socials.join(" · ") || NO_SOCIALS,
  };
}
