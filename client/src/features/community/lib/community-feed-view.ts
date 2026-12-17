import { COMMUNITY_NO_FLIGHTS } from "@shared/community/community-feed.contract";
import { COMMUNITY_REGION_KEYS, type CommunityRegion } from "@shared/community/community-region";
import type { CommunityFacets, CommunityFacetValue, CommunityPost, CommunityRegionFacet, CommunitySummary, CommunityWhen } from "../types";
import { PAGE_SIZE, WHEN_TABS } from "./community-feed";

const LONDON = "Europe/London";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface LondonDate {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
}

const londonFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: LONDON,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function londonDate(date: Date): LondonDate {
  const parts: Record<string, number> = {};
  for (const part of londonFormat.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return { y: parts.year ?? 0, m: parts.month ?? 1, d: parts.day ?? 1, h: parts.hour ?? 0, min: parts.minute ?? 0 };
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** "Wed 16 Dec 2026" in London time (the hero's date). */
export function todayText(now: Date = new Date()): string {
  const l = londonDate(now);
  const weekday = WEEKDAYS[new Date(Date.UTC(l.y, l.m - 1, l.d)).getUTCDay()];
  return `${weekday} ${l.d} ${MONTHS[l.m - 1]} ${l.y}`;
}

/**
 * When a post was received: "Just now", "N minutes ago", "Nh ago" (same London day), "Yesterday at 09:30",
 * else "Mon 14 Dec at 09:30" (the weekday only within the last week).
 */
export function postedAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const minutes = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 60000));
  if (minutes < 60) return minutes < 2 ? "Just now" : `${minutes} minutes ago`;
  const a = londonDate(then);
  const b = londonDate(now);
  const dayDiff = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
  if (dayDiff <= 0) return `${Math.floor(minutes / 60)}h ago`;
  const time = `${pad2(a.h)}:${pad2(a.min)}`;
  if (dayDiff === 1) return `Yesterday at ${time}`;
  const weekday = WEEKDAYS[new Date(Date.UTC(a.y, a.m - 1, a.d)).getUTCDay()];
  return `${dayDiff < 7 ? `${weekday} ` : ""}${a.d} ${MONTHS[a.m - 1]} at ${time}`;
}

/** "£1,299" (whole pounds), or "—" when there is no usable price. */
export function gbpWhole(value: string | number | null | undefined): string {
  const n = typeof value === "number" ? value : parseFloat(value ?? "");
  return Number.isFinite(n) ? `£${Math.round(n).toLocaleString("en-GB")}` : "—";
}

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

/** Initials of every word in the name, up to three ("Tina Hay" -> "TH"). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 3);
}

const AVATAR_COLOURS = ["#2D4262", "#B45309", "#047857", "#7C3AED", "#1D4ED8", "#BE185D", "#0E7490", "#4B5563"];

/** A stable colour for a name (same hash as the design). */
export function avatarColour(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return AVATAR_COLOURS[h % AVATAR_COLOURS.length];
}

/** Gradient colours of a holiday-type tile and of the art on a card without a photo. */
export const REGION_COLOURS: Record<CommunityRegion | "all", [string, string]> = {
  all: ["#F59E0B", "#B45309"],
  med: ["#0EA5E9", "#1D4ED8"],
  car: ["#14B8A6", "#0E7490"],
  usa: ["#EF4444", "#1E3A8A"],
  uae: ["#F59E0B", "#B45309"],
  uk: ["#64748B", "#1F2D44"],
  lodge: ["#65A30D", "#14532D"],
  cruise: ["#6366F1", "#1E1B4B"],
  other: ["#94A3B8", "#475569"],
};

export function regionColours(key: string): [string, string] {
  if (key === "all") return REGION_COLOURS.all;
  return (COMMUNITY_REGION_KEYS as readonly string[]).includes(key) ? REGION_COLOURS[key as CommunityRegion] : REGION_COLOURS.other;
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

export interface RegionTileModel {
  key: string;
  label: string;
  count: number;
  /** "12 posts" */
  countText: string;
  on: boolean;
}

export function postsText(n: number): string {
  return `${n} ${n === 1 ? "post" : "posts"}`;
}

/** "All types" first (the sum of the types, which don't overlap), then every type the server lists. */
export function regionTileModels(regions: CommunityRegionFacet[] | undefined, selected: string[]): RegionTileModel[] {
  const list = regions ?? [];
  const total = list.reduce((sum, r) => sum + r.count, 0);
  const tiles: RegionTileModel[] = [{ key: "all", label: "All types", count: total, countText: postsText(total), on: selected.length === 0 }];
  for (const r of list) tiles.push({ key: r.key, label: r.label, count: r.count, countText: postsText(r.count), on: selected.includes(r.key) });
  return tiles;
}

export function regionLabelMap(regions: CommunityRegionFacet[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const r of regions ?? []) map[r.key] = r.label;
  return map;
}

// ── Filter panel ──────────────────────────────────────────────────────────────────────────────────

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  on: boolean;
  /** No posts and not picked: shown dimmed and not clickable. */
  off: boolean;
}

function option(value: string, label: string, count: number, selected: readonly string[]): FacetOption {
  const on = selected.includes(value);
  return { value, label, count, on, off: count === 0 && !on };
}

/**
 * Options for a facet: the server's values, plus any picked value the server no longer lists (count 0, so it
 * can still be unticked), plus the `fixed` values the panel always shows (count 0 when missing).
 */
export function facetOptions(values: CommunityFacetValue[] | undefined, selected: readonly string[], fixed: readonly string[] = []): FacetOption[] {
  const counts = new Map<string, number>();
  for (const v of fixed) counts.set(v, 0);
  for (const v of values ?? []) counts.set(v.value, v.count);
  for (const v of selected) if (!counts.has(v)) counts.set(v, 0);
  return Array.from(counts, ([value, count]) => option(value, value, count, selected));
}

/** Top places shown before "Show all". */
export const DESTINATION_TOP = 8;

export interface DestinationModel {
  options: FacetOption[];
  total: number;
  /** "In Mediterranean, USA" or "42 places". */
  note: string;
  hasMore: boolean;
  moreLabel: string;
}

/**
 * The Destination group: picked places first, then most posts, then name. Without a search only the top 8
 * show (all of them once "Show all" is on); a search lists every match and hides the toggle.
 */
export function destinationModel(
  values: CommunityFacetValue[] | undefined,
  selected: readonly string[],
  search: string,
  showAll: boolean,
  pickedRegionLabels: string[],
): DestinationModel {
  const q = search.trim().toLowerCase();
  const all = facetOptions(values, selected).sort((a, b) => Number(b.on) - Number(a.on) || b.count - a.count || a.value.localeCompare(b.value));
  const matches = q ? all.filter((o) => o.value.toLowerCase().includes(q)) : all;
  const options = showAll || q ? matches : matches.slice(0, DESTINATION_TOP);
  return {
    options,
    total: all.length,
    note: pickedRegionLabels.length > 0 ? `In ${pickedRegionLabels.join(", ")}` : `${all.length} places`,
    hasMore: !q && all.length > DESTINATION_TOP,
    moreLabel: showAll ? "Show fewer" : `Show all ${all.length}`,
  };
}

// ── Results footer ────────────────────────────────────────────────────────────────────────────────

export function resultText(total: number): string {
  return postsText(total);
}

export function emptyHint(pillCount: number): string {
  return pillCount > 1 ? "Try removing one of the filters above." : "Try another date or holiday type.";
}

export function shownText(shown: number, total: number): string {
  return `Showing ${Math.min(shown, total)} of ${total}`;
}

export function shownPercent(shown: number, total: number): number {
  return Math.round((Math.min(shown, total) / Math.max(1, total)) * 100);
}

export function showMoreLabel(shown: number, total: number): string {
  return `Show ${Math.min(PAGE_SIZE, Math.max(0, total - shown))} more`;
}
