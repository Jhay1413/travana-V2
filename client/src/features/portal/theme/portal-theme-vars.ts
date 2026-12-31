/** The agency's theme as CSS variables for the `.portal-theme` wrapper (never :root). No theme, no variables. */
import { buildBrandTheme, DEFAULT_BRAND_COLOURS } from "@shared/agency-profile/brand-theme";
import { contrastRatio, hexToHslTriple, hexToRgb } from "@shared/color";
import type { HeadingFont } from "@shared/agency-profile/agency-profile.contract";
import type { PortalTheme } from "../api/portal-branding";

/** The portal's sand (--portal-sand): the darkest of its light backgrounds, so text that reads on it reads on cream and white. */
const SAND = "#efe3d3";
const MIN_CONTRAST = 4.5;

export const HEADING_FONT_STACKS: Record<HeadingFont, string> = {
  poppins: '"Poppins", system-ui, sans-serif',
  inter: '"Inter", system-ui, sans-serif',
  montserrat: '"Montserrat", system-ui, sans-serif',
  "playfair-display": '"Playfair Display", Georgia, "Times New Roman", serif',
};

function mix(hex: string, target: 0 | 255, amount: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const channel = (v: number) => Math.round(v + (target - v) * amount).toString(16).padStart(2, "0");
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
}

/** The colour itself when it reads against `background`, else the nearest darker (0) or lighter (255) shade that does. */
export function readableShade(hex: string, background: string, target: 0 | 255): string {
  for (let step = 0; step <= 20; step += 1) {
    const shade = mix(hex, target, step / 20);
    if ((contrastRatio(shade, background) ?? 1) >= MIN_CONTRAST) return shade;
  }
  return mix(hex, target, 1);
}

const hsl = (hex: string): string => hexToHslTriple(hex) ?? "";

export function portalThemeVars(theme: PortalTheme | null): Record<string, string> {
  if (!theme) return {};
  const brand = buildBrandTheme(theme);
  const vars: Record<string, string> = {};

  // Main is both a surface under white text and heading text on cream, so a pale one is deepened until it works as both.
  const main = theme.main ? readableShade(brand.main.hex, SAND, 0) : DEFAULT_BRAND_COLOURS.main;
  if (theme.main) {
    vars["--portal-navy"] = hsl(main);
    vars["--portal-navy-deep"] = hsl(mix(main, 0, 0.4));
    vars["--primary"] = hsl(main);
    vars["--primary-foreground"] = buildBrandTheme({ main }).mainForeground.hsl;
  }
  if (theme.button) {
    const button = brand.button.hex;
    vars["--portal-amber"] = brand.button.hsl;
    vars["--accent"] = brand.button.hsl;
    vars["--accent-foreground"] = brand.buttonForeground.hsl;
    vars["--ring"] = brand.button.hsl;
    vars["--portal-amber-ink"] = hsl(readableShade(button, SAND, 0));
    vars["--portal-amber-soft"] = hsl(readableShade(button, main, 255));
  }
  // buildBrandTheme swaps a text colour too pale to read for the default: then the portal's own ink stays.
  if (theme.text && brand.text.hex === theme.text.trim().toLowerCase()) {
    const ink = hsl(readableShade(brand.text.hex, SAND, 0));
    vars["--portal-ink"] = ink;
    vars["--foreground"] = ink;
  }
  if (brand.headingFont) vars["--portal-font-serif"] = HEADING_FONT_STACKS[brand.headingFont];
  return vars;
}
