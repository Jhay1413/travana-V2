import { randomUUID } from "node:crypto";
import type { CommunityPostImage } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import {
  COMMUNITY_POST_KEY_PREFIX,
  copyPublicImageToPrefix,
  isCopyableImageKey,
  isPublicImageKey,
  isStoredProxyUrl,
  s3KeyFromStoredUrl,
} from "../../utils/image-storage";
import { copyCommunityImage, copyCommunityImages } from "../community-post-ingest/community-post-ingest.images";

type ImageKind = "keep" | "s3-copy" | "external";

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * What to do with one submitted photo (refuses with 400 when it cannot be used):
 * - our proxy URL under community-posts/: keep as is;
 * - our proxy URL under another public prefix (quote, social, hub... photos): copy inside S3 into this post's folder;
 * - an external http(s) address: download through the SSRF-safe copier;
 * - anything else (data:, a private key, a relative path, javascript:): refused.
 */
export function classifyDealFinderImage(url: string): ImageKind {
  if (isStoredProxyUrl(url)) {
    const key = s3KeyFromStoredUrl(url);
    if (key === null || !isPublicImageKey(key)) throw new AppError("One of the photos is not available", 400);
    if (key.startsWith(COMMUNITY_POST_KEY_PREFIX)) return "keep";
    // Only deal galleries and social uploads may be copied (never logos or training files).
    if (!isCopyableImageKey(key)) throw new AppError("One of the photos is not available", 400);
    return "s3-copy";
  }
  if (isHttpUrl(url)) return "external";
  throw new AppError("Images must be uploaded images or http(s) links", 400);
}

export interface ResolveImagesDeps {
  copyExternal?: (postId: string, sourceUrl: string) => Promise<string>;
  copyInternal?: (sourceKey: string, keyPrefix: string) => Promise<string>;
}

/**
 * The post's stored photo list for a save. Order follows `submitted`. A photo whose submitted address is already stored
 * on the post (`existing`) is reused, so an edit never copies twice. A copy that fails is skipped (logged), like the
 * ingest. S3 objects are never deleted here: an old copy a later edit drops stays in the bucket.
 */
export async function resolveDealFinderImages(
  postId: string,
  submitted: readonly string[],
  existing: readonly CommunityPostImage[],
  deps: ResolveImagesDeps = {},
): Promise<CommunityPostImage[]> {
  const kinds = new Map(submitted.map((url) => [url, classifyDealFinderImage(url)] as const));
  const copyExternal = deps.copyExternal ?? copyCommunityImage;
  const copyInternal = deps.copyInternal ?? copyPublicImageToPrefix;

  return copyCommunityImages(postId, submitted, existing, {
    copy: async (id, sourceUrl) => {
      const kind = kinds.get(sourceUrl);
      if (kind === "keep") return sourceUrl;
      if (kind === "s3-copy") {
        const key = s3KeyFromStoredUrl(sourceUrl);
        if (key === null) throw new Error("Image key is not readable");
        return copyInternal(key, `${COMMUNITY_POST_KEY_PREFIX}${id}`);
      }
      return copyExternal(id, sourceUrl);
    },
  });
}

/** A fresh id for a new post (its photos are copied under this id before the row exists). */
export function newDealFinderPostId(): string {
  return randomUUID();
}
