import sharp from "sharp";
import type { AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import { isSvg, sniffImageMime } from "../../utils/image-sniff";
import {
  deleteImageByStoredUrl,
  ORG_BRANDING_KEY_PREFIX,
  s3KeyFromStoredUrl,
  uploadBufferToS3,
} from "../../utils/image-storage";

/** The longest side an SVG is rasterised to. SVGs themselves are never stored: they can carry scripts. */
export const SVG_MAX_SIDE = 2048;
const SVG_BASE_DENSITY = 72;
/** Larger inputs are refused before they are decoded: a small file can unpack to gigabytes. */
const INPUT_LIMITS = { limitInputPixels: 40_000_000 };
/** The longest side a stored raster may have. */
export const RASTER_MAX_SIDE = 4096;
const RASTER_FIT = { fit: "inside", withoutEnlargement: true } as const;

export interface PreparedImage {
  buffer: Buffer;
  mime: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
}

const orgPrefix = (orgId: string): string => `${ORG_BRANDING_KEY_PREFIX}${orgId}/`;

/** The S3 key when `url` is one of this agency's own branding uploads, else null. */
export function ownBrandingKey(orgId: string, url: string): string | null {
  // "&" or "#" would let the served query differ from the key checked here.
  const key = /[&#]/.test(url) ? null : s3KeyFromStoredUrl(url);
  const prefix = orgPrefix(orgId);
  return key && key.startsWith(prefix) && key.length > prefix.length ? key : null;
}

async function rasteriseSvg(source: Buffer): Promise<PreparedImage> {
  const meta = await sharp(source, { ...INPUT_LIMITS, density: SVG_BASE_DENSITY }).metadata();
  const longSide = Math.max(meta.width ?? 0, meta.height ?? 0);
  if (!longSide) throw new Error("SVG has no size");
  const density = Math.min(100_000, Math.max(1, (SVG_BASE_DENSITY * SVG_MAX_SIDE) / longSide));
  const { data, info } = await sharp(source, { ...INPUT_LIMITS, density })
    .resize(SVG_MAX_SIDE, SVG_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, mime: "image/png", width: info.width, height: info.height };
}

/**
 * Re-encodes a raster in its own format. A phone photo carries EXIF data (including where it was taken) and these
 * images are public: sharp writes none of it unless asked. The rotation flag goes with it, so it is applied first.
 */
async function reencodeRaster(source: Buffer, mime: "image/jpeg" | "image/png" | "image/webp"): Promise<PreparedImage> {
  const animated = ((await sharp(source, INPUT_LIMITS).metadata()).pages ?? 1) > 1;
  const oriented = animated ? sharp(source, { ...INPUT_LIMITS, animated: true }) : sharp(source, INPUT_LIMITS).rotate();
  const pipeline = oriented.resize(RASTER_MAX_SIDE, RASTER_MAX_SIDE, RASTER_FIT);
  const encoded =
    mime === "image/jpeg" ? pipeline.jpeg({ quality: 92 }) : mime === "image/webp" ? pipeline.webp({ quality: 92 }) : pipeline.png();
  const { data, info } = await encoded.toBuffer({ resolveWithObject: true });
  return { buffer: data, mime, width: info.width, height: info.pageHeight ?? info.height };
}

/**
 * The bytes to store for an image, or null when they are not a usable PNG, JPEG, WebP or SVG.
 * `allowGif` is for converting logos saved before uploads existed: a GIF becomes a PNG.
 */
export async function prepareImage(source: Buffer, options: { allowGif?: boolean } = {}): Promise<PreparedImage | null> {
  const mime = sniffImageMime(source);
  try {
    if (!mime) return isSvg(source) ? await rasteriseSvg(source) : null;
    if (mime === "image/gif") {
      if (!options.allowGif) return null;
      const { data, info } = await sharp(source, INPUT_LIMITS)
        .resize(RASTER_MAX_SIDE, RASTER_MAX_SIDE, RASTER_FIT)
        .png()
        .toBuffer({ resolveWithObject: true });
      return { buffer: data, mime: "image/png", width: info.width, height: info.height };
    }
    return await reencodeRaster(source, mime);
  } catch {
    return null;
  }
}

/** The bytes inside a data:image/... URL, or null. */
export function decodeImageDataUrl(url: string): Buffer | null {
  const match = /^\s*data:image\/[\w.+-]+((?:;[^;,]*)*),([\s\S]*)$/i.exec(url);
  if (!match) return null;
  const [, params, payload] = match;
  if (/;\s*base64/i.test(params)) return Buffer.from(payload, "base64");
  try {
    return Buffer.from(decodeURIComponent(payload), "utf8");
  } catch {
    return Buffer.from(payload, "utf8");
  }
}

export const isImageDataUrl = (value: unknown): value is string => typeof value === "string" && /^\s*data:image\//i.test(value);

export function storeImage(orgId: string, slot: AgencyImageSlot, image: PreparedImage): Promise<string> {
  return uploadBufferToS3(image.buffer, image.mime, `${orgPrefix(orgId)}${slot}`);
}

/** Removes one of this agency's own uploads. Best effort: a failure is logged, never thrown. */
export async function discardBrandingImage(orgId: string, url: string): Promise<void> {
  try {
    await deleteImageByStoredUrl(url, [orgPrefix(orgId)]);
  } catch (err) {
    console.warn("[agency-profile] could not remove an unused image:", err instanceof Error ? err.message : "error");
  }
}

const near = (ratio: number, target: number): boolean => Math.abs(ratio - target) / target <= 0.05;

/** Advice about an image's shape or size. Never blocks the upload. */
export function imageWarnings(slot: AgencyImageSlot, width: number, height: number): string[] {
  const ratio = width / height;
  if ((slot === "icon" || slot === "badge") && (!near(ratio, 1) || (slot === "icon" && Math.min(width, height) < 512))) {
    return ["Icon should be square and at least 512 × 512."];
  }
  if (slot === "emailHeader" && (!near(ratio, 4) || width < 1200)) return ["Email header works best at 1200 × 300."];
  if (slot === "shareImage" && (!near(ratio, 1.9) || width < 1200)) return ["Sharing image works best at 1200 × 630."];
  return [];
}
