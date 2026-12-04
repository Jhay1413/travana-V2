import { isJobActive, POST_IMAGE_SIZE } from "@/features/image-upscale";
import type { UpscaleJob } from "@/features/image-upscale";
import type { UrlImage } from "./editor.types";

/** Gifs are never formatted (the server leaves them alone). */
const isGifUrl = (url: string) => /\.gif(\?|#|$)/i.test(url);

const isKnownSquare = (img: UrlImage) => img.sourceWidth === POST_IMAGE_SIZE && img.sourceHeight === POST_IMAGE_SIZE;

/**
 * Ticked gallery images worth formatting in the background: not a gif, and not already exactly 1080x1080
 * (a size not measured yet counts as "maybe", the server decides).
 */
export function preformatCandidates(urlImages: readonly UrlImage[]): string[] {
  return urlImages.filter((img) => img.selected && !isGifUrl(img.url) && !isKnownSquare(img)).map((img) => img.url);
}

/** Newest job per original url (jobs arrive newest first, but do not rely on it). */
function latestByUrl(jobs: readonly UpscaleJob[]): Map<string, UpscaleJob> {
  const latest = new Map<string, UpscaleJob>();
  for (const job of jobs) {
    if (job.sourceKind !== "quote_image") continue;
    const seen = latest.get(job.originalUrl);
    if (!seen || job.createdAt > seen.createdAt) latest.set(job.originalUrl, job);
  }
  return latest;
}

const isReady = (job: UpscaleJob | undefined) =>
  !!job && job.status === "done" && !!job.resultUrl && !job.revertedAt && job.resultWidth === POST_IMAGE_SIZE && job.resultHeight === POST_IMAGE_SIZE;

export interface PreformatStatus {
  /** Candidates whose formatting is queued, running, or being requested right now. */
  formatting: number;
  /** Ticked images with a measured size that the server would format and that already have a finished copy. */
  readyMeasured: number;
}

/**
 * Overall background-formatting state for the ticked images. `requested` are urls the editor has just asked the
 * server about (no job row visible yet), so the note does not flicker off between the request and the first job.
 */
export function preformatStatus(
  urlImages: readonly UrlImage[],
  jobs: readonly UpscaleJob[],
  requested: ReadonlySet<string>,
): PreformatStatus {
  const latest = latestByUrl(jobs);
  let formatting = 0;
  for (const url of preformatCandidates(urlImages)) {
    const job = latest.get(url);
    if (isReady(job)) continue;
    if ((job && isJobActive(job)) || (!job && requested.has(url))) formatting++;
  }
  const readyMeasured = urlImages.filter(
    (img) =>
      img.selected &&
      img.sourceWidth !== undefined &&
      !isKnownSquare(img) &&
      !isGifUrl(img.url) &&
      isReady(latest.get(img.url)),
  ).length;
  return { formatting, readyMeasured };
}
