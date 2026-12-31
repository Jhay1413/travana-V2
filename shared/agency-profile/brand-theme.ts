import { contrastRatio, hexToHslTriple } from "../color";
import { HEADING_FONTS, type HeadingFont } from "./agency-profile.contract";

/** The Customer Hub's own navy, amber and ink (client/src/features/portal/theme/portal-theme.css). */
export const DEFAULT_BRAND_COLOURS = { main: "#002c60", button: "#de7621", text: "#1b2433" } as const;

/**
 * The blue every agency was given at sign-up without choosing it. The agency profile page and the Customer Hub
 * theme treat it as "no main colour"; the staff app still uses whatever is stored.
 */
export const SIGN_UP_BRAND_COLOUR = "#2563eb";

export function isSignUpBrandColour(value: unknown): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === SIGN_UP_BRAND_COLOUR;
}

const WHITE = "#ffffff";
const BLACK = "#000000";
const MIN_TEXT_CONTRAST = 4.5;

export interface ThemeColour {
  hex: string;
  /** The `H S% L%` triple CSS variables hold. */
  hsl: string;
}

export interface BrandTheme {
  main: ThemeColour;
  mainForeground: ThemeColour;
  button: ThemeColour;
  buttonForeground: ThemeColour;
  text: ThemeColour;
  /** null = keep the surface's own fonts. */
  headingFont: HeadingFont | null;
}

export interface BrandThemeInput {
  main?: string | null;
  button?: string | null;
  text?: string | null;
  headingFont?: string | null;
}

function validHex(value: string | null | undefined): string | null {
  const v = value?.trim().toLowerCase() ?? "";
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

function colour(hex: string): ThemeColour {
  return { hex, hsl: hexToHslTriple(hex) ?? "" };
}

const ratio = (a: string, b: string) => contrastRatio(a, b) ?? 1;

/**
 * White or ink, whichever reads better on the colour. A mid tone can defeat both, so black
 * stands in then: black or white always reaches 4.5.
 */
function foregroundFor(background: string): ThemeColour {
  const best = ratio(background, WHITE) >= ratio(background, DEFAULT_BRAND_COLOURS.text) ? WHITE : DEFAULT_BRAND_COLOURS.text;
  if (ratio(background, best) >= MIN_TEXT_CONTRAST) return colour(best);
  return colour(ratio(background, WHITE) >= ratio(background, BLACK) ? WHITE : BLACK);
}

/** Each colour falls back on its own: an invalid one, or a text colour too pale to read on white. */
export function buildBrandTheme(input: BrandThemeInput): BrandTheme {
  const main = validHex(input.main) ?? DEFAULT_BRAND_COLOURS.main;
  const button = validHex(input.button) ?? DEFAULT_BRAND_COLOURS.button;
  const chosenText = validHex(input.text);
  const text = chosenText && ratio(chosenText, WHITE) >= MIN_TEXT_CONTRAST ? chosenText : DEFAULT_BRAND_COLOURS.text;
  return {
    main: colour(main),
    mainForeground: foregroundFor(main),
    button: colour(button),
    buttonForeground: foregroundFor(button),
    text: colour(text),
    headingFont: HEADING_FONTS.find((f) => f === input.headingFont) ?? null,
  };
}

/** The design's plain-English reading of a contrast ratio. */
export function contrastLabel(value: number): string {
  if (value >= MIN_TEXT_CONTRAST) return "Easy to read";
  if (value >= 3) return "OK for big text only";
  return "Hard to read: pick a darker or lighter shade";
}
