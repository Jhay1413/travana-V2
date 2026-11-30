const FONTS_LINK_ID = "marketing-fonts";
/** Exactly the reference design's families and weights. */
export const MARKETING_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800&family=Inter:wght@400;500;600;700&display=swap";

/**
 * Loads Montserrat and Inter the first time a marketing page mounts. Nothing is added to index.html,
 * so the CRM never downloads these fonts.
 */
export function loadMarketingFonts(doc: Document = document): void {
  if (doc.getElementById(FONTS_LINK_ID)) return;
  const link = doc.createElement("link");
  link.id = FONTS_LINK_ID;
  link.rel = "stylesheet";
  link.href = MARKETING_FONTS_HREF;
  doc.head.appendChild(link);
}
