import type { CommunityPostImage } from "@shared/schema";
import {
  copyPublicImageToPrefix,
  deleteImageByStoredUrl,
  isCopyableImageKey,
  s3KeyFromStoredUrl,
} from "../../utils/image-storage";

/** Where an agency's own quote photos live (the same folder uploads to a quote use). */
export const QUOTE_IMAGES_PREFIX = "quote-images";

export interface CommunityImageCopyDeps {
  copy?: (sourceKey: string, keyPrefix: string) => Promise<string>;
  remove?: (storedUrl: string) => Promise<void>;
}

export interface CommunityImageCopyResult {
  /** Our stored copies under quote-images/, in the post's photo order. */
  urls: string[];
  /** How many photos could not be copied (not a copyable key, or the copy failed). */
  skipped: number;
}

/**
 * Copies a community post's photos into quote-images/ so the agency's quote owns its own files (a quote gallery only
 * accepts deal prefixes, and deleting the quote must never touch the shared community copies). One bad photo is skipped,
 * never fatal; the caller reports it as a warning.
 */
export async function copyCommunityImagesToQuote(
  images: readonly CommunityPostImage[],
  deps: CommunityImageCopyDeps = {},
): Promise<CommunityImageCopyResult> {
  const copy = deps.copy ?? copyPublicImageToPrefix;
  const urls: string[] = [];
  let skipped = 0;
  for (const image of images) {
    const key = s3KeyFromStoredUrl(image.url);
    if (key === null || !isCopyableImageKey(key)) {
      skipped += 1;
      continue;
    }
    try {
      urls.push(await copy(key, QUOTE_IMAGES_PREFIX));
    } catch (err) {
      console.error("[CommunityPost] photo copy failed:", err instanceof Error ? err.message : err);
      skipped += 1;
    }
  }
  return { urls, skipped };
}

/** Best-effort removal of copies made for an add that did not complete; never throws. */
export async function removeCopiedQuoteImages(urls: readonly string[], deps: CommunityImageCopyDeps = {}): Promise<void> {
  const remove = deps.remove ?? ((url: string) => deleteImageByStoredUrl(url));
  await Promise.all(
    urls.map(async (url) => {
      try {
        await remove(url);
      } catch (err) {
        console.error("[CommunityPost] photo cleanup failed:", err instanceof Error ? err.message : err);
      }
    }),
  );
}
