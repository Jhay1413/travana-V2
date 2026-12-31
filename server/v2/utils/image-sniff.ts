/** What a file's own bytes say it is: a file name or Content-Type header alone is never trusted. */

export type SniffedImageMime = "image/jpeg" | "image/png" | "image/gif" | "image/webp";

/** The raster image type the first bytes say it is, or null. */
export function sniffImageMime(buf: Buffer): SniffedImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/** An XML declaration or processing instruction, a comment, or a doctype without an internal subset. */
const XML_PROLOGUE = /^\s*(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*>)/i;

/** Entity declarations can expand without limit when the file is parsed. */
const XML_ENTITIES = /<!ENTITY|<!DOCTYPE[^>[]*\[/i;

/**
 * True when the document's first element is <svg> and it declares no entities or internal subset.
 * An HTML page that merely contains an svg is not one.
 */
export function isSvg(buf: Buffer): boolean {
  let text = buf.toString("utf8").replace(/^\uFEFF/, "");
  if (XML_ENTITIES.test(text)) return false;
  for (let match = XML_PROLOGUE.exec(text); match; match = XML_PROLOGUE.exec(text)) {
    text = text.slice(match[0].length);
  }
  return /^\s*<svg[\s/>]/i.test(text);
}
