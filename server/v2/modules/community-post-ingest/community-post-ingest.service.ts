import { randomUUID } from "node:crypto";
import { COMMUNITY_POST_SOURCE_JSON_IMPORT } from "@shared/schema";
import type { CommunityPost, CommunityPostImage } from "@shared/schema";
import { communityRegionFor } from "@shared/community/community-region";
import { AppError } from "../../utils/error-handler";
import { isUniqueViolation } from "../../utils/pg-errors";
import { communityPostIngestRepository as repo } from "./community-post-ingest.repository";
import { copyCommunityImages, deleteCommunityImages } from "./community-post-ingest.images";
import { parseBatchItem } from "./community-post-ingest.validator";
import { COMMUNITY_POST_SOURCE } from "./community-post-ingest.types";
import type { BatchItemResult, CommunityPostInput, CommunityPostWrite, UpsertOptions, UpsertResult } from "./community-post-ingest.types";

const MAX_RAW_PAYLOAD_CHARS = 100_000;

/** The raw delivery is kept for debugging; an oversized one is dropped rather than stored. */
function boundedRawPayload(raw: unknown): unknown {
  try {
    return JSON.stringify(raw).length <= MAX_RAW_PAYLOAD_CHARS ? raw : null;
  } catch {
    return null;
  }
}

function sameMoney(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  return Number(a) === Number(b);
}

const SEP = "\u0000";

/** JSON with sorted keys, so two equal objects compare equal whatever their key order (jsonb reorders keys). */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * True when the delivery changes the deal itself: any content field, or the list of photos the scraper asked for.
 * The requested list (source_image_urls) is compared, not the copies that succeeded, so a photo that cannot be fetched
 * does not look like a change on every re-send. A re-send of the same data (or a change only to sourceUpdatedAt / the
 * raw payload) is not a content change, so agencies that copied the post are not warned for nothing.
 */
export function hasContentChanged(existing: CommunityPost, next: CommunityPostWrite): boolean {
  return (
    existing.title !== next.title ||
    existing.subtitle !== next.subtitle ||
    existing.destination !== next.destination ||
    existing.country !== next.country ||
    existing.hotel_name !== next.hotel_name ||
    existing.tour_operator !== next.tour_operator ||
    existing.departure_airport !== next.departure_airport ||
    existing.board_basis !== next.board_basis ||
    existing.nights !== next.nights ||
    existing.travel_date !== next.travel_date ||
    !sameMoney(existing.price, next.price) ||
    existing.price_basis !== next.price_basis ||
    existing.currency !== next.currency ||
    existing.deal_url !== next.deal_url ||
    existing.hook !== next.hook ||
    existing.caption !== next.caption ||
    existing.who_for !== next.who_for ||
    existing.hashtags.join(SEP) !== next.hashtags.join(SEP) ||
    existing.source_image_urls.join(SEP) !== next.source_image_urls.join(SEP) ||
    // A JSON import carries the whole quote form: a change to it (flight times, room...) is a content change too.
    // Scraper and Deal finder posts are unaffected.
    (existing.source === COMMUNITY_POST_SOURCE_JSON_IMPORT && next.form_values !== undefined && stableJson(existing.form_values ?? null) !== stableJson(next.form_values))
  );
}

/**
 * A delivery that must not change the post: older than the data we hold, or not newer than the moment the scraper
 * withdrew it (a late retry of an old PUT must not resurrect a withdrawn post). A delivery with no sourceUpdatedAt is
 * never "older": it is applied (and revives a withdrawn post). The repository repeats this check atomically in SQL.
 */
export function isIgnoredDelivery(existing: CommunityPost, incoming: Date | null): boolean {
  if (!incoming) return false;
  if (existing.source_updated_at && incoming.getTime() < existing.source_updated_at.getTime()) return true;
  if (existing.withdrawn_at && incoming.getTime() <= existing.withdrawn_at.getTime()) return true;
  return false;
}

/** Wire input -> table columns (PROVISIONAL field list: change the mapping here with the validator). */
function toColumns(input: CommunityPostInput, images: CommunityPostImage[], raw: unknown, formValues?: Record<string, unknown>): CommunityPostWrite {
  return {
    title: input.title,
    subtitle: input.subtitle,
    destination: input.destination,
    country: input.country,
    hotel_name: input.hotelName,
    tour_operator: input.tourOperator,
    departure_airport: input.departureAirport,
    board_basis: input.boardBasis,
    nights: input.nights,
    travel_date: input.travelDate,
    price: input.price,
    price_basis: input.priceBasis,
    currency: input.currency,
    deal_url: input.dealUrl,
    hashtags: input.hashtags,
    hook: input.hook,
    caption: input.caption,
    who_for: input.whoFor,
    // The tile is derived on every write (not part of the change check: it follows the country and holiday type).
    region: communityRegionFor(input.country, input.holidayType),
    images,
    source_image_urls: input.images,
    source_updated_at: input.sourceUpdatedAt,
    raw_payload: boundedRawPayload(raw),
    ...(formValues ? { form_values: formValues } : {}),
  };
}

function toResult(post: CommunityPost, outcome: UpsertResult["outcome"]): UpsertResult {
  return { id: post.id, externalId: post.external_id, status: post.status, outcome };
}

async function updateExisting(existing: CommunityPost, input: CommunityPostInput, raw: unknown, formValues?: Record<string, unknown>): Promise<UpsertResult> {
  if (isIgnoredDelivery(existing, input.sourceUpdatedAt)) return toResult(existing, "ignored");

  const images = await copyCommunityImages(existing.id, input.images, existing.images);
  const { source_updated_at: _incoming, ...columns } = toColumns(input, images, raw, formValues);
  const updated = await repo.applyDelivery(existing.id, columns, {
    incomingSourceUpdatedAt: input.sourceUpdatedAt,
    contentChanged: hasContentChanged(existing, { ...columns, source_updated_at: input.sourceUpdatedAt }),
  });
  if (updated) return toResult(updated, "updated");

  // The conditional update touched nothing: a newer delivery (or a withdrawal) got in first. Report the current state.
  const current = await repo.findBySourceExternalId(existing.source, existing.external_id);
  if (!current) throw new AppError("Community post not found", 404);
  return toResult(current, "ignored");
}

export const communityPostIngestService = {
  /** Idempotent upsert by (source, externalId): "created" the first time, "updated" after, "ignored" for a stale delivery. */
  async upsert(externalId: string, input: CommunityPostInput, raw: unknown, options: UpsertOptions = {}): Promise<UpsertResult> {
    const source = options.source ?? COMMUNITY_POST_SOURCE;
    const existing = await repo.findBySourceExternalId(source, externalId);
    if (existing) return updateExisting(existing, input, raw, options.formValues);

    const id = randomUUID();
    const images = await copyCommunityImages(id, input.images, []);
    try {
      const created = await repo.insert({
        id,
        source,
        external_id: externalId,
        status: "active",
        ...toColumns(input, images, raw, options.formValues),
      });
      return toResult(created, "created");
    } catch (err) {
      // The photos copied for this id belong to no row now: remove them (whatever the failure was).
      await deleteCommunityImages(images);
      if (!isUniqueViolation(err)) throw err;
      // A concurrent first delivery of the same post won the race: apply this one as an update on top of it.
      const winner = await repo.findBySourceExternalId(source, externalId);
      if (!winner) throw err;
      return updateExisting(winner, input, raw, options.formValues);
    }
  },

  /** Marks the post withdrawn (and when). Unknown externalId = 404. Withdrawing twice is fine. */
  async withdraw(externalId: string): Promise<void> {
    const row = await repo.withdraw(COMMUNITY_POST_SOURCE, externalId);
    if (!row) throw new AppError("Community post not found", 404);
  },

  /** Up to 50 items, each applied on its own; one bad item never fails the others. */
  async upsertBatch(items: readonly unknown[]): Promise<BatchItemResult[]> {
    const results: BatchItemResult[] = [];
    for (const item of items) {
      const parsed = parseBatchItem(item);
      if (!parsed.ok) {
        results.push({ externalId: parsed.externalId, outcome: "error", error: parsed.error });
        continue;
      }
      try {
        const r = await communityPostIngestService.upsert(parsed.externalId, parsed.input, parsed.raw);
        results.push({ externalId: parsed.externalId, outcome: r.outcome, id: r.id, status: r.status });
      } catch (err) {
        console.error(`[community-post-ingest] batch item ${parsed.externalId} failed:`, err instanceof Error ? err.message : err);
        results.push({ externalId: parsed.externalId, outcome: "error", error: "Could not save this item" });
      }
    }
    return results;
  },
};
