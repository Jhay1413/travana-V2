import { scheduleDeepLink, scheduleQuoteDeepLink } from "@/features/social";
import type { AddToSocialResult, CommunityPost } from "../types";

export interface AddResultToast {
  title: string;
  description: string;
  variant?: "destructive";
}

/** Label of the disabled Add button when the deal has no travel date (a quote can't be made without one). */
export const NO_TRAVEL_DATE_LABEL = "No travel date";

/** Toasts shown after "Add to social posts": the already-added / generation-failed notice, then one per server warning. */
export function addResultToasts(result: AddToSocialResult): AddResultToast[] {
  const toasts: AddResultToast[] = [];
  if (result.alreadyAdded) {
    toasts.push({ title: "Already added", description: "Your shop already has this deal in Social Posts. Opening that post." });
  } else if (result.generationFailed) {
    toasts.push({
      title: "Added, but the text needs a check",
      description: "The post was added but its text couldn't be written automatically, so please check it before scheduling.",
      variant: "destructive",
    });
  }
  const warnings = (result.warnings ?? []).filter((w) => w.trim());
  if (warnings.length > 0) toasts.push({ title: "Added with changes", description: warnings.join("\n") });
  return toasts;
}

/** Where to go after an add: the new social quote's editor, else the legacy general post's. */
export function addResultLink(result: Pick<AddToSocialResult, "quoteId" | "postId">): string {
  return result.quoteId ? scheduleQuoteDeepLink(result.quoteId) : scheduleDeepLink(result.postId);
}

/** Link for "Added · Open": the quote first, else the legacy general post; null when the deal isn't added. */
export function addedOpenLink(post: { addedQuoteId?: string | null; addedPostId?: string | null }): string | null {
  if (post.addedQuoteId) return scheduleQuoteDeepLink(post.addedQuoteId);
  if (post.addedPostId) return scheduleDeepLink(post.addedPostId);
  return null;
}

/** Why Add is off for this deal, or null when it can be added. */
export function addDisabledReason(post: Pick<CommunityPost, "travelDate">): string | null {
  return post.travelDate ? null : NO_TRAVEL_DATE_LABEL;
}
