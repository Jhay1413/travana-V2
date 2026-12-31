/**
 * The portal's fonts, bundled with the app (@fontsource): a customer's browser never asks Google for them. Each set is
 * a dynamic import, so it is only downloaded when a portal screen first needs it.
 */
import type { HeadingFont } from "@shared/agency-profile/agency-profile.contract";

export type FontSet = "base" | HeadingFont;

// Only the weights the portal draws: light (300), regular and medium (500), with light and regular italics.
// Playfair Display has no 300. Poppins 400/600 in the base set covers the app font on anything outside the wrapper (toasts).
const FONT_IMPORTS: Record<FontSet, () => Promise<unknown>> = {
  base: () =>
    Promise.all([
      import("@fontsource/cormorant-garamond/300.css"),
      import("@fontsource/cormorant-garamond/400.css"),
      import("@fontsource/cormorant-garamond/500.css"),
      import("@fontsource/cormorant-garamond/300-italic.css"),
      import("@fontsource/cormorant-garamond/400-italic.css"),
      import("@fontsource/jost/300.css"),
      import("@fontsource/jost/400.css"),
      import("@fontsource/jost/500.css"),
      import("@fontsource/poppins/400.css"),
      import("@fontsource/poppins/600.css"),
    ]),
  poppins: () =>
    Promise.all([
      import("@fontsource/poppins/300.css"),
      import("@fontsource/poppins/400.css"),
      import("@fontsource/poppins/500.css"),
      import("@fontsource/poppins/300-italic.css"),
      import("@fontsource/poppins/400-italic.css"),
    ]),
  inter: () =>
    Promise.all([
      import("@fontsource/inter/300.css"),
      import("@fontsource/inter/400.css"),
      import("@fontsource/inter/500.css"),
      import("@fontsource/inter/300-italic.css"),
      import("@fontsource/inter/400-italic.css"),
    ]),
  montserrat: () =>
    Promise.all([
      import("@fontsource/montserrat/300.css"),
      import("@fontsource/montserrat/400.css"),
      import("@fontsource/montserrat/500.css"),
      import("@fontsource/montserrat/300-italic.css"),
      import("@fontsource/montserrat/400-italic.css"),
    ]),
  "playfair-display": () =>
    Promise.all([
      import("@fontsource/playfair-display/400.css"),
      import("@fontsource/playfair-display/500.css"),
      import("@fontsource/playfair-display/400-italic.css"),
    ]),
};

/** Loads each font set once; a failed download is forgotten so the next screen tries again. */
export function createFontLoader(imports: Record<FontSet, () => Promise<unknown>>): (font: FontSet | null) => void {
  const started = new Set<FontSet>();
  return (font) => {
    if (!font || started.has(font)) return;
    started.add(font);
    imports[font]().catch(() => started.delete(font));
  };
}

const loadFont = createFontLoader(FONT_IMPORTS);

/** Cormorant Garamond and Jost, the first time the portal mounts. */
export function loadPortalFonts(): void {
  loadFont("base");
}

/** The agency's chosen heading font; nothing when it has none. */
export function loadHeadingFont(font: HeadingFont | null): void {
  loadFont(font);
}
