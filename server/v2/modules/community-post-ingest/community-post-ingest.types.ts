import type { CommunityPost, CommunityPostStatus } from "@shared/schema";
import type { CommunityWhoFor } from "@shared/community/community-feed.contract";

/** The only scraper that pushes community posts today; (source, externalId) identifies a post. */
export const COMMUNITY_POST_SOURCE = "ai-scraper";

/**
 * PROVISIONAL: the scraper's real payload spec is not known yet. This is the agreed working field list; to change it,
 * edit this interface, the zod schema in community-post-ingest.validator.ts and the field mapping in
 * community-post-ingest.service.ts (toColumns / hasContentChanged). Nothing else depends on the wire names.
 *
 * Request signing (also provisional): every request carries X-Travana-Timestamp (unix seconds) and
 * X-Travana-Signature = "sha256=" + LOWER-CASE hex HMAC-SHA256(COMMUNITY_INGEST_SECRET, `${timestamp}.${METHOD}.${originalUrl}.${rawBody}`),
 * METHOD upper case, originalUrl the exact request target ("/api/v2/ingest/community-posts/<externalId>", query string
 * included), rawBody the bytes sent ("" for DELETE). 300 s clock skew; an exact repeat of a signature is refused (401).
 * See server/v2/middlewares/auth/require-ingest-signature.ts.
 *
 * A cleaned (HTML stripped, trimmed) delivery. No post text comes from the scraper: deal data only.
 */
export interface CommunityPostInput {
  title: string;
  subtitle: string | null;
  destination: string | null;
  country: string | null;
  hotelName: string | null;
  tourOperator: string | null;
  departureAirport: string | null;
  boardBasis: string | null;
  nights: number | null;
  /** YYYY-MM-DD. */
  travelDate: string | null;
  /** Money as a decimal string with two places ("1234.00"). */
  price: string | null;
  priceBasis: "pp" | "total" | null;
  /** Upper-case ISO currency code. */
  currency: string;
  dealUrl: string | null;
  hashtags: string[];
  /** Card hook ("Price drop"), at most 40 characters. */
  hook: string | null;
  /** Card caption, at most 500 characters. */
  caption: string | null;
  whoFor: CommunityWhoFor | null;
  /** The holiday type NAME (only used to pick the Lodges / Cruises tile; not stored). */
  holidayType: string | null;
  /** https URLs on the scraper's side; copied into our own storage. */
  images: string[];
  sourceUpdatedAt: Date | null;
}

export type UpsertOutcome = "created" | "updated" | "ignored";

export interface UpsertResult {
  id: string;
  externalId: string;
  status: CommunityPostStatus;
  outcome: UpsertOutcome;
}

export type BatchItemResult =
  | { externalId: string | null; outcome: UpsertOutcome; id: string; status: CommunityPostStatus }
  | { externalId: string | null; outcome: "error"; error: string };

/** The columns an upsert writes (the repository maps these onto the table). */
export type CommunityPostWrite = Pick<
  CommunityPost,
  | "title" | "subtitle" | "destination" | "country" | "hotel_name" | "tour_operator" | "departure_airport" | "board_basis"
  | "nights" | "travel_date" | "price" | "price_basis" | "currency" | "deal_url" | "hashtags" | "images" | "source_image_urls"
  | "source_updated_at" | "raw_payload" | "region" | "hook" | "caption" | "who_for"
> & {
  /** The quote-form values of a post that carries a full quote (JSON import). Absent = the column is not touched. */
  form_values?: Record<string, unknown> | null;
};

/** What a caller other than the signed scraper endpoint adds to an upsert. */
export interface UpsertOptions {
  /** The post's source (default: the scraper). */
  source?: string;
  /** The full quote form, stored in community_posts.form_values. */
  formValues?: Record<string, unknown>;
}
