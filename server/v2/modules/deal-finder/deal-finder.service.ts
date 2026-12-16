import { COMMUNITY_POST_SOURCE_DEAL_FINDER } from "@shared/schema";
import type { CommunityPost, CommunityPostImage } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import {
  buildImageKey,
  buildImageProxyUrl,
  COMMUNITY_POST_KEY_PREFIX,
  getPresignedPutUrl,
} from "../../utils/image-storage";
import { activityLogService } from "../activity-log/activity-log.service";
import { airportService } from "../airport/airport.service";
import { hasContentChanged } from "../community-post-ingest/community-post-ingest.service";
import type { CommunityPostWrite } from "../community-post-ingest/community-post-ingest.types";
import { jsonMapperService } from "../json-mapper/json-mapper.service";
import { scraperService, type ImportPageInput, type ScraperCallContext } from "../scraper/scraper.service";
import { buildImportPageResponse } from "../scraper/scraper-import-response";
import { tourOperatorService } from "../tour-operator/tour-operator.service";
import { newDealFinderPostId, resolveDealFinderImages } from "./deal-finder.images";
import { dealFinderRepository, type DealFinderFeedRow } from "./deal-finder.repository";
import type {
  DealFinderFeedFilters,
  DealFinderFeedItem,
  DealFinderFeedPage,
  DealFinderPost,
  DealFinderPostColumns,
  DealFinderPostInput,
  DealFinderPresignResult,
  DealFinderRemoveResult,
  DealFinderSupplierOption,
  DealFinderTourOperatorOption,
  DealFinderUpdateResult,
} from "./deal-finder.types";

type JsonMappingInput = Parameters<typeof jsonMapperService.mapJsonToIds>[0];

const NOT_FOUND = "Deal not found";
/** Photos a Deal finder uploads go under this folder, one sub-folder per person. */
const UPLOAD_PREFIX = `${COMMUNITY_POST_KEY_PREFIX}uploads`;

/**
 * A Deal finder belongs to no agency: the scraper gets a narrow call context with a null org (nothing is checked
 * against an agency's AI limit and nothing is metered; Travana pays). No role or agency scope is ever built.
 */
function noOrgContext(userId: string): ScraperCallContext {
  return { orgId: null, userId };
}

function priceBasisOf(value: string | null): "pp" | "total" | null {
  return value === "pp" || value === "total" ? value : null;
}

function toFeedItem(row: DealFinderFeedRow, userId: string): DealFinderFeedItem {
  const mine = row.created_by === userId;
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    destination: row.destination,
    country: row.country,
    hotelName: row.hotel_name,
    tourOperator: row.tour_operator,
    departureAirport: row.departure_airport,
    boardBasis: row.board_basis,
    nights: row.nights,
    travelDate: row.travel_date,
    price: row.price,
    priceBasis: priceBasisOf(row.price_basis),
    currency: row.currency,
    dealUrl: row.deal_url,
    images: row.images.map((image) => ({ url: image.url })),
    createdAt: row.created_at.toISOString(),
    mine,
    // Someone else's hidden post never reaches the feed; "hidden" is only ever reported on the caller's own.
    status: mine && row.status === "hidden" ? "hidden" : "active",
  };
}

function toPost(row: CommunityPost): DealFinderPost {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    destination: row.destination,
    country: row.country,
    hotelName: row.hotel_name,
    tourOperator: row.tour_operator,
    departureAirport: row.departure_airport,
    boardBasis: row.board_basis,
    nights: row.nights,
    travelDate: row.travel_date,
    price: row.price,
    priceBasis: priceBasisOf(row.price_basis),
    currency: row.currency,
    dealUrl: row.deal_url,
    images: row.images.map((image) => ({ url: image.url })),
    createdAt: row.created_at.toISOString(),
    mine: true,
    status: row.status === "hidden" ? "hidden" : "active",
    hashtags: row.hashtags,
    contentUpdatedAt: row.content_updated_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    formValues: row.form_values ?? null,
  };
}

function toColumns(input: DealFinderPostInput, images: DealFinderPostColumns["images"]): DealFinderPostColumns {
  const { deal } = input;
  return {
    title: deal.title,
    subtitle: deal.subtitle,
    destination: deal.destination,
    country: deal.country,
    hotel_name: deal.hotelName,
    tour_operator: deal.tourOperator,
    departure_airport: deal.departureAirport,
    board_basis: deal.boardBasis,
    nights: deal.nights,
    travel_date: deal.travelDate,
    price: deal.price,
    price_basis: deal.priceBasis,
    currency: deal.currency,
    deal_url: deal.dealUrl,
    hashtags: deal.hashtags,
    images,
    source_image_urls: input.images,
    form_values: input.formValues,
  };
}

/** The content fields as the ingest's change check reads them (formValues is deliberately not content). */
/** Each submitted address that is one of the post's stored copies becomes the address it was copied from; order kept, repeats dropped. */
function sourceAddressesOf(submitted: readonly string[], stored: readonly CommunityPostImage[]): string[] {
  const sourceOf = new Map(stored.map((image) => [image.url, image.sourceUrl]));
  return Array.from(new Set(submitted.map((url) => sourceOf.get(url) ?? url)));
}

function asWrite(columns: DealFinderPostColumns): CommunityPostWrite {
  const { form_values: _formValues, ...content } = columns;
  return { ...content, source_updated_at: null, raw_payload: null };
}

export const dealFinderService = {
  /** The feed: everything staff see plus the caller's own live posts (all), or just the caller's own (mine). */
  async list(userId: string, filters: DealFinderFeedFilters): Promise<DealFinderFeedPage> {
    const { rows, total } = await dealFinderRepository.findFeedPaginated(filters, userId);
    return { items: rows.map((row) => toFeedItem(row, userId)), total, page: filters.page, pageSize: filters.pageSize };
  },

  /** One of the caller's own live posts (hidden ones included), with its saved form values. */
  async getOwn(userId: string, id: string): Promise<DealFinderPost> {
    const row = await dealFinderRepository.findOwnLive(id, userId);
    if (!row) throw new AppError(NOT_FOUND, 404);
    return toPost(row);
  },

  /** Saves a new deal: photos copied into our storage first, then the row (source 'deal-finder', no agency). */
  async create(userId: string, input: DealFinderPostInput): Promise<DealFinderPost> {
    const id = newDealFinderPostId();
    const images = await resolveDealFinderImages(id, input.images, []);
    const row = await dealFinderRepository.insert({
      id,
      source: COMMUNITY_POST_SOURCE_DEAL_FINDER,
      external_id: id,
      status: "active",
      created_by: userId,
      ...toColumns(input, images),
    });
    activityLogService.recordEntity({ orgId: null, userId }, "community_post.created", { type: "community_post", id: row.id, label: row.title });
    return toPost(row);
  },

  /**
   * Edits an own deal. The status never changes (a post Super Admin hid stays hidden). Copies of the deal show
   * "changed" only when the content really changed; saving the same deal again, or only the form values, is not a change.
   */
  async update(userId: string, id: string, input: DealFinderPostInput): Promise<DealFinderUpdateResult> {
    const existing = await dealFinderRepository.findOwnLive(id, userId);
    if (!existing) throw new AppError(NOT_FOUND, 404);
    // The form sends back the stored copy addresses it was given: translate each back to the address it was made from, so
    // saving the same photos again reads as "no change" (and nothing is copied twice).
    const submitted = sourceAddressesOf(input.images, existing.images);
    const images = await resolveDealFinderImages(id, submitted, existing.images);
    const columns = toColumns({ ...input, images: submitted }, images);
    // A photo that could not be copied when the deal was created is in source_image_urls but not in images; the form
    // never sees it, so it must not make a re-save look like a change.
    const copied = new Set(existing.images.map((image) => image.sourceUrl));
    const comparable = { ...existing, source_image_urls: existing.source_image_urls.filter((url) => copied.has(url)) };
    const contentChanged = hasContentChanged(comparable, asWrite(columns));
    const row = await dealFinderRepository.updateOwn(id, userId, columns, contentChanged);
    // The post was withdrawn (or removed) between the read and the write.
    if (!row) throw new AppError(NOT_FOUND, 404);
    activityLogService.recordEntity(
      { orgId: null, userId },
      "community_post.edited",
      { type: "community_post", id: row.id, label: row.title },
      { metadata: { contentChanged } },
    );
    return { post: toPost(row), contentChanged };
  },

  /** Removes an own deal the same way the scraper withdraws one: agency copies show "Source deal withdrawn". Never deletes photos. */
  async remove(userId: string, id: string): Promise<DealFinderRemoveResult> {
    const result = await dealFinderRepository.withdrawOwn(id, userId);
    const withdrawnAt = result?.post.withdrawn_at;
    if (!result || !withdrawnAt) throw new AppError(NOT_FOUND, 404);
    const row = result.post;
    // A repeat remove of a post that is already gone answers the same way but is not logged a second time.
    if (result.changed) {
      activityLogService.recordEntity({ orgId: null, userId }, "community_post.removed", { type: "community_post", id: row.id, label: row.title });
    }
    return { id: row.id, status: row.status === "hidden" ? "hidden" : "withdrawn", withdrawnAt: withdrawnAt.toISOString() };
  },

  /** Direct-to-S3 upload URLs under community-posts/uploads/<userId>/ (the server picks every key). */
  async presignUploads(userId: string, files: { contentType: string; size: number }[]): Promise<DealFinderPresignResult[]> {
    return Promise.all(
      files.map(async ({ contentType, size }) => {
        // The extension comes from the content type, never from the client's file name; the size is signed into the URL.
        const key = buildImageKey(`${UPLOAD_PREFIX}/${userId}`, "", contentType);
        const uploadUrl = await getPresignedPutUrl(key, contentType, size);
        return { uploadUrl, key, proxyUrl: buildImageProxyUrl(key) };
      }),
    );
  },

  async listAirports() {
    return airportService.listAirports();
  },

  /** The global catalogue, no agency link: no commission, balance weeks or credentials. */
  async listTourOperators(): Promise<DealFinderTourOperatorOption[]> {
    const rows = await tourOperatorService.listActiveCatalogue();
    return rows.map((row) => ({
      id: row.id,
      linkId: null,
      name: row.name,
      logo_url: row.logo_url,
      code: row.code,
      commission_percentage: null,
      balance_due_weeks: null,
      is_active: true,
    }));
  },

  /** Active suppliers for the import picker: key and name only. */
  async listSuppliers(): Promise<DealFinderSupplierOption[]> {
    const rows = await scraperService.listActiveOptions();
    return rows.map((row) => ({ supplierKey: row.supplierKey, supplierName: row.supplierName, isActive: true }));
  },

  /** The Import Deal bar: same pipeline as an agent's import, with no agency (nothing metered, no usage check). */
  async importPage(userId: string, body: ImportPageInput): Promise<{ data: Record<string, unknown>; message: string }> {
    const result = await scraperService.importFromPage(body, noOrgContext(userId), userId);
    return buildImportPageResponse(result, { audience: "no-org" });
  },

  /** Names -> catalogue ids. Reads and fills the shared catalogues like an agent's import, but never creates a tour operator. */
  async mapToIds(userId: string, body: JsonMappingInput) {
    return jsonMapperService.mapJsonToIds(body, null, userId, false);
  },
};
