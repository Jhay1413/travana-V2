// Constants and pure helpers of the Community posts feed contract (GET /community-posts and GET /deal-finder/posts).

export const COMMUNITY_WHEN_KEYS = ["today", "yesterday", "week", "all"] as const;
export type CommunityWhen = (typeof COMMUNITY_WHEN_KEYS)[number];

export const COMMUNITY_SORT_KEYS = ["new", "price", "soon"] as const;
export type CommunitySort = (typeof COMMUNITY_SORT_KEYS)[number];

/** Price-per-person buckets: key, label, and [from, to) in pounds. */
export const COMMUNITY_PRICE_BUCKETS = [
  { key: "u300", label: "Under £300", from: null, to: 300 },
  { key: "300", label: "£300 to £600", from: 300, to: 600 },
  { key: "600", label: "£600 to £1,000", from: 600, to: 1000 },
  { key: "1000", label: "£1,000 and over", from: 1000, to: null },
] as const;
export type CommunityPriceKey = (typeof COMMUNITY_PRICE_BUCKETS)[number]["key"];
export const COMMUNITY_PRICE_KEYS = COMMUNITY_PRICE_BUCKETS.map((b) => b.key) as readonly CommunityPriceKey[];

export const COMMUNITY_WHO_FOR = ["Families", "Couples", "Adults only", "Groups"] as const;
export type CommunityWhoFor = (typeof COMMUNITY_WHO_FOR)[number];

export const COMMUNITY_HOOK_MAX = 40;
export const COMMUNITY_CAPTION_MAX = 500;

/** The "Flying from" value of a deal with no departure airport. */
export const COMMUNITY_NO_FLIGHTS = "No flights";

/** Price per person from the deal's price: the price itself for "pp" (or no basis), half of it for "total" (the 2-adult rule). */
export function communityPricePerPerson(price: string | null | undefined, basis: string | null | undefined): string | null {
  if (price === null || price === undefined || price === "") return null;
  const amount = Number(price);
  if (!Number.isFinite(amount)) return null;
  if (basis !== "total") return amount.toFixed(2);
  // whole pence, halved and rounded up (the database's round() on the same figure)
  return (Math.ceil(Math.round(amount * 100) / 2) / 100).toFixed(2);
}

/** The bucket a price per person falls in, or null when there is no price. */
export function communityPriceBucket(perPerson: string | number | null | undefined): CommunityPriceKey | null {
  if (perPerson === null || perPerson === undefined || perPerson === "") return null;
  const value = Number(perPerson);
  if (!Number.isFinite(value)) return null;
  const bucket = COMMUNITY_PRICE_BUCKETS.find((b) => (b.from === null || value >= b.from) && (b.to === null || value < b.to));
  return bucket ? bucket.key : null;
}

const LONDON_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });

/** YYYY-MM-DD of an instant on the Europe/London calendar. */
export function londonDay(date: Date): string {
  return LONDON_DAY.format(date);
}
