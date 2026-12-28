import { scheduleDeepLink, scheduleQuoteDeepLink } from "@/features/social";
import type { AddToSocialResult, CommunityPost } from "../types";

export interface AddResultToast {
  title: string;
  description: string;
  variant?: "destructive";
}

/** Label of the disabled Add button when the deal has no travel date (a quote can't be made without one). */
export const NO_TRAVEL_DATE_LABEL = "No travel date";

/**
 * The ONE toast shown after "Add to social posts" (the user stays on Community Posts). The app shows one toast at a time,
 * so the server warnings go under the same title instead of a second toast that would replace the first.
 */
export function addResultToasts(result: AddToSocialResult, dealName?: string): AddResultToast[] {
  // Several deals can be added at once, so each toast names its deal on the first line.
  const named = (lines: string[]) => [dealName?.trim(), ...lines].filter((line): line is string => !!line).join("\n");
  if (result.alreadyAdded) return [{ title: "Already added", description: named(["Your shop already has this deal in Social Posts."]) }];
  const warnings = (result.warnings ?? []).filter((w) => w.trim());
  if (result.generationFailed) {
    const lead = "The post was added but its text couldn't be written automatically, so please check it before scheduling.";
    return [{ title: "Added, but the text needs a check", description: named([lead, ...warnings]), variant: "destructive" }];
  }
  return [{ title: "Added to Social Posts", description: named(warnings.length > 0 ? warnings : ["The deal is ready to schedule on Social Posts."]) }];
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
