import axios from "axios";
import { assertPublicHttpUrl, createPublicOnlyAgents } from "../../utils/safe-fetch-url";
import { ALLOWED_IMAGE_MIME_TYPES, COMMUNITY_POST_KEY_PREFIX, deleteImageByStoredUrl, uploadBufferToS3 } from "../../utils/image-storage";
import type { CommunityPostImage } from "@shared/schema";

export const COMMUNITY_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
/** One photo gets this long (connect + download). */
export const COMMUNITY_IMAGE_TIMEOUT_MS = 5_000;
/** All photos of one delivery share this budget; photos not started when it runs out are skipped. */
export const COMMUNITY_IMAGES_BUDGET_MS = 60_000;
export const COMMUNITY_IMAGE_CONCURRENCY = 4;

type AllowedMime = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

function isAllowedMime(value: string): value is AllowedMime {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value);
}

/** The image type the first bytes say it is, or null: the Content-Type header alone is never trusted. */
export function sniffImageMime(buf: Buffer): AllowedMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8") return "image/gif";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/**
 * Downloads one scraper image and stores it under community-posts/<postId>/. Returns the proxy URL; throws when the image
 * cannot be used. Public hosts only: the host is checked up front AND the connection is pinned to the public address it
 * resolved (no DNS rebinding); redirects, oversize files, slow hosts and non-image bytes are refused.
 */
export async function copyCommunityImage(postId: string, sourceUrl: string): Promise<string> {
  await assertPublicHttpUrl(sourceUrl);
  const res = await axios.get<ArrayBuffer>(sourceUrl, {
    responseType: "arraybuffer",
    timeout: COMMUNITY_IMAGE_TIMEOUT_MS,
    signal: AbortSignal.timeout(COMMUNITY_IMAGE_TIMEOUT_MS),
    maxContentLength: COMMUNITY_IMAGE_MAX_BYTES,
    maxBodyLength: COMMUNITY_IMAGE_MAX_BYTES,
    maxRedirects: 0,
    ...createPublicOnlyAgents(),
  });
  const buffer = Buffer.from(res.data);
  if (buffer.length === 0 || buffer.length > COMMUNITY_IMAGE_MAX_BYTES) throw new Error("Image is empty or too large");
  const header: unknown = res.headers?.["content-type"];
  const declared = typeof header === "string" ? header.split(";")[0].trim().toLowerCase() : "";
  const sniffed = sniffImageMime(buffer);
  if (!sniffed || !isAllowedMime(declared) || declared !== sniffed) throw new Error("Not an allowed image type");
  return uploadBufferToS3(buffer, sniffed, `${COMMUNITY_POST_KEY_PREFIX}${postId}`);
}

export interface CopyImagesOptions {
  copy?: (postId: string, sourceUrl: string) => Promise<string>;
  concurrency?: number;
  budgetMs?: number;
  now?: () => number;
}

/**
 * The post's photo list for a delivery: a photo whose source address is already stored is reused (no second download),
 * new ones are copied 4 at a time within a 60 s budget (photos not started by then are skipped), and any that fail are
 * skipped (logged, never fatal). Order follows `sourceUrls`.
 */
export async function copyCommunityImages(
  postId: string,
  sourceUrls: readonly string[],
  existing: readonly CommunityPostImage[],
  options: CopyImagesOptions = {},
): Promise<CommunityPostImage[]> {
  const copy = options.copy ?? copyCommunityImage;
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? COMMUNITY_IMAGES_BUDGET_MS);
  const stored = new Map(existing.map((image) => [image.sourceUrl, image.url]));
  const slots: (CommunityPostImage | null)[] = new Array(sourceUrls.length).fill(null);
  let next = 0;

  async function worker(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= sourceUrls.length) return;
      const sourceUrl = sourceUrls[i];
      const reused = stored.get(sourceUrl);
      if (reused) {
        slots[i] = { url: reused, sourceUrl };
        continue;
      }
      if (now() >= deadline) {
        console.warn(`[community-post-ingest] image budget used up for post ${postId}: skipped ${sourceUrl}`);
        continue;
      }
      try {
        slots[i] = { url: await copy(postId, sourceUrl), sourceUrl };
      } catch (err) {
        console.warn(`[community-post-ingest] skipped image for post ${postId}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  const workers = Math.max(1, Math.min(options.concurrency ?? COMMUNITY_IMAGE_CONCURRENCY, sourceUrls.length));
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return slots.filter((slot): slot is CommunityPostImage => slot !== null);
}

/** Removes stored copies nobody references (a first delivery that lost its insert). Never throws. */
export async function deleteCommunityImages(images: readonly CommunityPostImage[]): Promise<void> {
  await Promise.all(
    images.map((image) =>
      deleteImageByStoredUrl(image.url, [COMMUNITY_POST_KEY_PREFIX]).catch((err: unknown) => {
        console.warn("[community-post-ingest] could not remove an orphaned image:", err instanceof Error ? err.message : err);
      }),
    ),
  );
}
