import { COMMUNITY_NO_FLIGHTS } from "@shared/community/community-feed.contract";
import type { CommunityFacets, CommunityPost, CommunityRegionFacet, CommunitySummary, CommunityWhen } from "../types";
import { PAGE_SIZE, WHEN_TABS } from "./community-feed";
import { MONTHS, postsText } from "@/components/shared/post-board/format";

export {
  DESTINATION_TOP,
  REGION_COLOURS,
  destinationModel,
  facetOptions,
  regionColours,
  regionTileModels,
  type DestinationModel,
  type FacetOption,
  type RegionTileModel,
} from "@/components/shared/post-board/facets";
export { avatarColour, gbpWhole, initials, postedAgo, postsText, shownPercent, shownText, todayText } from "@/components/shared/post-board/format";

/** "15 Mar 2027" from "2027-03-15", or null. Read as a calendar day, so no timezone shift. */
export function shortTravelDate(value: string | null | undefined): string | null {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})/.exec(value) : null;
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : null;
}

export const NO_FLIGHTS = COMMUNITY_NO_FLIGHTS;
export const SCRAPER_POSTER = "Travana deals";

type CardPost = Pick<CommunityPost, "travelDate" | "nights" | "boardBasis" | "departureAirport" | "whoFor">;

/** The fact chips under the caption: travel date, nights, board, "From <airport>" / "No flights", who it's for. */
export function cardFacts(post: CardPost): string[] {
  const facts: string[] = [];
  const date = shortTravelDate(post.travelDate);
  if (date) facts.push(date);
  if (post.nights) facts.push(`${post.nights} ${post.nights === 1 ? "night" : "nights"}`);
  if (post.boardBasis) facts.push(post.boardBasis);
  facts.push(post.departureAirport ? `From ${post.departureAirport}` : NO_FLIGHTS);
  if (post.whoFor) facts.push(post.whoFor);
  return facts;
}

/** The headline: "Price drop: 7 nights in Alcudia" when there is a hook. */
export function cardTitle(post: Pick<CommunityPost, "hook" | "title">): string {
  const title = post.title || "Untitled";
  return post.hook ? `${post.hook}: ${title}` : title;
}

export function posterLabel(post: Pick<CommunityPost, "posterName">): string {
  return post.posterName?.trim() || SCRAPER_POSTER;
}

// ── Hero, tabs and tiles ──────────────────────────────────────────────────────────────────────────

/** "312 holiday posts · 4 new today". */
export function heroSub(summary: CommunitySummary | undefined): string {
  if (!summary) return "";
  return `${summary.all} holiday ${summary.all === 1 ? "post" : "posts"} · ${summary.newToday} new today`;
}

export interface WhenTabModel {
  key: CommunityWhen;
  label: string;
  count: number;
}

export function whenTabModels(facets: CommunityFacets | undefined): WhenTabModel[] {
  return WHEN_TABS.map((t) => ({ key: t.key, label: t.label, count: facets?.when[t.key] ?? 0 }));
}

export function regionLabelMap(regions: CommunityRegionFacet[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const r of regions ?? []) map[r.key] = r.label;
  return map;
}

// ── Results footer ────────────────────────────────────────────────────────────────────────────────

export function resultText(total: number): string {
  return postsText(total);
}

export function emptyHint(pillCount: number): string {
  return pillCount > 1 ? "Try removing one of the filters above." : "Try another date or holiday type.";
}

export function showMoreLabel(shown: number, total: number): string {
  return `Show ${Math.min(PAGE_SIZE, Math.max(0, total - shown))} more`;
}
