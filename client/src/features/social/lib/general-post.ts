import type { FreeQuoteStatusCounts } from "@/features/quote/api/quote.api";
import type { EnrichedQuote } from "@/features/quote/types";
import type {
  CommunitySourceWarning,
  CreateGeneralPostInput,
  GeneralPostItem,
  GeneralPostStatusCounts,
  TravelDeal,
} from "../api/social-post.api";
import { postToPlainText } from "../components/editor/preview-text";
import { derivePostStatus, type SocialPostStatus } from "./post-status";

/** Label shown on a general post's card and calendar chip. */
export const GENERAL_POST_LABEL = "General post";

/** Card name: the internal name, else the first line of the post text, else "General post". */
export function generalPostName(post: { title?: string | null; post?: string | null }): string {
  const name = (post.title ?? "").trim();
  if (name) return name;
  const firstLine = postToPlainText(post.post ?? "")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine || GENERAL_POST_LABEL;
}

/** Cover photo: the first ticked photo of the post, null when none is ticked (the card shows its placeholder). */
export function generalPostCover(post: { post_images?: readonly { url: string; selected: boolean }[] | null }): string | null {
  return post.post_images?.find((image) => image.selected)?.url ?? null;
}

/** Status of a general card, re-derived on the client clock so a passed time reads "Posted" without a refetch. */
export function generalPostStatus(post: Pick<GeneralPostItem, "id" | "onlySocialsId" | "postSchedule">, now: Date = new Date()): SocialPostStatus {
  return derivePostStatus({ dealId: post.id, onlySocialsId: post.onlySocialsId, postSchedule: post.postSchedule }, now);
}

/** Only an unscheduled draft can be deleted (the server refuses a post that is on OnlySocials). */
export function canDeleteGeneralPost(post: Pick<GeneralPostItem, "onlySocialsId">): boolean {
  return !post.onlySocialsId;
}

/**
 * Chip counts with the general posts added. "Not generated" is a quote-only state, so it stays as the quotes have it.
 * Undefined while the quote counts are still loading; a missing general count (still loading or switched off) adds nothing.
 */
export function mergeStatusCounts(
  quotes: FreeQuoteStatusCounts | undefined,
  general: GeneralPostStatusCounts | undefined,
): FreeQuoteStatusCounts | undefined {
  if (!quotes) return undefined;
  if (!general) return quotes;
  return {
    total: quotes.total + general.total,
    not_generated: quotes.not_generated,
    draft: quotes.draft + general.draft,
    scheduled: quotes.scheduled + general.scheduled,
    posted: quotes.posted + general.posted,
  };
}

export type BoardItem =
  | { kind: "general"; key: string; post: GeneralPostItem }
  | { kind: "quote"; key: string; quote: EnrichedQuote };

/** General posts first (newest first, as served), then the quote cards; a repeated id is shown once. */
export function buildBoardItems(general: readonly GeneralPostItem[], quotes: readonly EnrichedQuote[]): BoardItem[] {
  const seen = new Set<string>();
  const items: BoardItem[] = [];
  for (const post of general) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    items.push({ kind: "general", key: `general-${post.id}`, post });
  }
  for (const quote of quotes) items.push({ kind: "quote", key: `quote-${quote.id}`, quote });
  return items;
}

/** Body of POST /social-posts: only the fields that have a value. */
export function buildCreateGeneralPayload(input: { name: string; post: string }): CreateGeneralPostInput {
  const payload: CreateGeneralPostInput = {};
  const name = input.name.trim();
  if (name) payload.title = name;
  if (input.post.trim()) payload.post = input.post;
  return payload;
}

/** Placeholder deal the editor opens on for a new general post; it has no id until the first save creates the row. */
export function newGeneralDeal(): TravelDeal {
  return blankDeal({ id: "", title: "", post: "", post_images: null, onlySocialsId: null, postSchedule: null, only_socials_targets: null, created_at: "" });
}

/** The editor's deal for an existing general card. */
export function generalItemToDeal(item: GeneralPostItem): TravelDeal {
  return blankDeal({
    id: item.id,
    title: item.title,
    post: item.post,
    post_images: item.post_images,
    onlySocialsId: item.onlySocialsId,
    postSchedule: item.postSchedule,
    only_socials_targets: item.only_socials_targets,
    created_at: item.created_at ?? "",
    communitySourceWarning: item.communitySourceWarning ?? null,
  });
}

/** Small warning shown on a post copied from a Community post whose source changed or was withdrawn; null when there is none. */
export function communitySourceWarningText(warning: CommunitySourceWarning | null | undefined): string | null {
  if (warning === "changed") return "Source deal changed since you added it";
  if (warning === "withdrawn") return "Source deal withdrawn";
  return null;
}

type DealCore = Pick<TravelDeal, "id" | "title" | "post" | "post_images" | "onlySocialsId" | "postSchedule" | "only_socials_targets" | "created_at"> &
  Partial<Pick<TravelDeal, "communitySourceWarning">>;

function blankDeal(core: DealCore): TravelDeal {
  return {
    ...core,
    subtitle: null,
    resortSummary: null,
    hashtags: [],
    travelDate: null,
    nights: null,
    boardBasis: null,
    departureAirport: null,
    luggageTransfers: null,
    price: null,
    quote_id: null,
  };
}

/** A general post has no quote; this is the only thing that tells the editor to run in its general mode. */
export function isGeneralDeal(deal: Pick<TravelDeal, "quote_id"> | null | undefined): boolean {
  return !!deal && deal.quote_id === null;
}

/** A general post that has no row yet. */
export function isNewGeneralDeal(deal: Pick<TravelDeal, "quote_id" | "id"> | null | undefined): boolean {
  return isGeneralDeal(deal) && deal?.id === "";
}

export const GENERAL_EMPTY_MESSAGE = "Add some text or a photo before scheduling this post";

/** Why a general post cannot be scheduled yet because it is empty, else null. */
export function generalEmptyReason(input: { plainTextLength: number; imageCount: number }): string | null {
  return input.plainTextLength === 0 && input.imageCount === 0 ? GENERAL_EMPTY_MESSAGE : null;
}

/** "Calendar view · 3 scheduled · 1 draft" from the merged (quote + general) counts; "" while they load. */
export function calendarCountsLine(counts: Pick<FreeQuoteStatusCounts, "scheduled" | "draft"> | undefined): string {
  if (!counts) return "";
  return `Calendar view · ${counts.scheduled} scheduled · ${counts.draft} ${counts.draft === 1 ? "draft" : "drafts"}`;
}
