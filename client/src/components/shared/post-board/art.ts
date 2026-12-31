import type { CSSProperties } from "react";

/**
 * Makes a URL safe inside a double-quoted CSS url("..."). Existing percent escapes are left alone
 * (the image proxy URL is already encoded, so encodeURI would turn %2F into %252F).
 */
export function cssUrl(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/%(?![0-9A-Fa-f]{2})/g, "%25")
    .replace(/"/g, "%22")
    .replace(/\\/g, "%5C")
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/'/g, "%27");
}

/** The dark gradient laid over a card's photo so the text on it stays readable. */
export const PHOTO_SHADE = "linear-gradient(180deg, rgba(15,27,46,.25) 0%, rgba(15,27,46,.7) 100%)";

/** A card's art: the photo under a dark gradient, else the two-colour gradient. */
export function postArtStyle(cover: string | null, colours: [string, string]): CSSProperties {
  if (cover) {
    return { backgroundImage: `${PHOTO_SHADE}, url("${cssUrl(cover)}")`, backgroundSize: "cover", backgroundPosition: "center" };
  }
  const [from, to] = colours;
  return { background: `radial-gradient(circle at 85% 15%, rgba(255,255,255,.35), transparent 35%), linear-gradient(135deg, ${from}, ${to})` };
}
