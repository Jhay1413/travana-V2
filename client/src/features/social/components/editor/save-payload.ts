import { scheduleToLocal } from "@/features/social/lib/schedule-time";
import type { PostImage, UpdatePostInput } from "@/features/social/api/social-post.api";

interface SaveTextInput {
  /** Internal card name; sent only for a general post (a quote's title is generated, and the server refuses it). */
  title?: string;
  post: string;
  /** Stored UTC publish time of the deal (null for a draft). */
  postSchedule: string | null | undefined;
  /** Still waiting to go out on OnlySocials: the server pushes the text there, so it needs the time to keep. */
  isPending: boolean;
  isScheduled: boolean;
  /** Account ticks to remember on a draft; empty/undefined when there is nothing to send. */
  accountIds?: number[];
  /** Gallery photos (order + ticks) to remember on a draft; null/undefined when there is nothing to save. */
  postImages?: PostImage[] | null;
  /** The cover (first ticked photo) the editor loaded with; undefined until the gallery is seeded. Sent with the photo list. */
  baselineCover?: string | null;
}

/**
 * Body of the "Save draft / Save changes" PATCH. A pending post also carries the wall-clock of its stored
 * schedule (in the browser's zone, like every other time sent to OnlySocials) so the server re-sends the same time.
 */
export function buildSaveTextPayload({ title, post, postSchedule, isPending, isScheduled, accountIds, postImages, baselineCover }: SaveTextInput): UpdatePostInput {
  const data: UpdatePostInput = { post };
  if (title !== undefined) data.title = title;
  if (!isScheduled && accountIds && accountIds.length > 0) data.accountIds = accountIds;
  // A scheduled post keeps its photos on OnlySocials until it is rescheduled; only a draft remembers the list.
  if (!isScheduled && postImages) {
    data.postImages = postImages;
    // Lets the server swap the quote's cover only when this save changed the cover, not when the list merely differs.
    if (baselineCover !== undefined) data.postImagesBaselineCover = baselineCover;
  }
  if (isPending) {
    const local = scheduleToLocal(postSchedule);
    if (local) data.postScheduleLocal = local;
  }
  return data;
}

/**
 * "Save & reschedule" saves the text first (a separate PATCH) except for a pending post: its reschedule request
 * already carries the text and the server saves it, so a pre-save would push the same text to OnlySocials twice.
 */
export function shouldPreSaveText(isPending: boolean): boolean {
  return !isPending;
}
