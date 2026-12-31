import { useEffect } from "react";
import { HEADING_FONTS, type HeadingFont } from "@shared/agency-profile/agency-profile.contract";
import { loadHeadingFont } from "@/features/portal";

/** Downloads the chosen heading font, so the preview draws in it. */
export function useHeadingFont(font: HeadingFont | null): void {
  useEffect(() => loadHeadingFont(font), [font]);
}

/** Downloads every heading font, so each choice can be shown in its own typeface. */
export function useAllHeadingFonts(): void {
  useEffect(() => HEADING_FONTS.forEach((font) => loadHeadingFont(font)), []);
}
