import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import type { ScopeOrTrusted } from "../../utils/scope-conditions";
import type { CommunityPost, CommunityPostStatus } from "@shared/schema";
import { findSeedCommission } from "@shared/tour-operator-seed";
import { packageTypeSettingsService } from "../../settings/package-type/package-type.service";
import { activityLogService } from "../activity-log/activity-log.service";
import { jsonMapperService } from "../json-mapper/json-mapper.service";
import { newQuoteService } from "../quote/quote.service";
import { socialPostService } from "../social-post/social-post.service";
import { canWriteOperators } from "../tour-operator/tour-operator-access";
import { tourOperatorLinkService } from "../tour-operator/tour-operator-link.service";
import { tourOperatorService } from "../tour-operator/tour-operator.service";
import { communityPostRepository } from "./community-post.repository";
import { communityCardFields } from "./community-post.mapper";
import { copyCommunityImagesToQuote, removeCopiedQuoteImages } from "./community-post.images";
import {
  assertCommunityPostUsable,
  buildQuoteFromFormValues,
  buildQuoteFromIngest,
  COMMUNITY_HOLIDAY_TYPE_NAME,
  ingestMapperInput,
  type CommunityQuoteMapping,
} from "./community-post.quote-mapper";
import type {
  AddToSocialResult,
  CommunityPostAdminFilters,
  CommunityPostAdminItem,
  CommunityPostAdminPage,
  CommunityPostAdminRow,
  CommunityPostItem,
  CommunityPostListFilters,
  CommunityPostPage,
  CommunityPostRow,
} from "./community-post.types";

function toItem(row: CommunityPostRow): CommunityPostItem {
  return {
    ...communityCardFields(row),
    addedPostId: row.added_post_id,
    addedQuoteId: row.added_quote_id,
  };
}

function toAdminItem(row: CommunityPostAdminRow): CommunityPostAdminItem {
  return {
    // No agency's copy is ever exposed on the Super Admin list.
    ...toItem({ ...row, added_post_id: null, added_quote_id: null }),
    externalId: row.external_id,
    source: row.source,
    status: row.status,
    contentUpdatedAt: row.content_updated_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    addedCount: Number(row.added_count),
    creatorName: row.creator_name ?? null,
  };
}

const NOT_AVAILABLE = "This community post is no longer available";

/** Best-effort removal of a quote made for an add that did not complete; never hides the original error. */
async function discardQuote(quoteId: string, scope: Scope): Promise<void> {
  try {
    await newQuoteService.deleteQuote(quoteId, scope);
  } catch (err) {
    console.error("[CommunityPost] could not discard the quote of a failed add:", err instanceof Error ? err.message : err);
  }
}

/**
 * A Deal finder's form carries a catalogue tour operator id. The agency rule is Import Deal's: an operator the agency has
 * linked is kept; an unlinked one is linked by admins and branch managers (seed commission, else none); everyone else gets
 * it blank plus a warning. Never an error.
 */
async function resolveFormOperator(operatorId: string, scope: Scope, warnings: string[]): Promise<string | null> {
  if (!operatorId) return null;
  if (await tourOperatorLinkService.isOperatorLinked(scope.orgId, operatorId)) return operatorId;
  // The seed commission and the wording follow the CATALOGUE operator, never the post's free text.
  const catalogue = (await tourOperatorService.listActiveCatalogue()).find((operator) => operator.id === operatorId);
  if (!catalogue) {
    warnings.push("The tour operator is not in the catalogue, so it was left blank.");
    return null;
  }
  if (canWriteOperators(scope)) {
    const link = await tourOperatorLinkService.ensureLinkForOrg(scope.orgId, operatorId, scope.userId, findSeedCommission(catalogue.name));
    if (link.created) warnings.push(`Added "${catalogue.name}" to your tour operators`);
    return operatorId;
  }
  warnings.push(`"${catalogue.name}" isn't in your agency's tour operators, so it was left blank. Ask an admin to add it on Tour Operators.`);
  return null;
}

/**
 * A saved form with no tour operator id (a JSON import keeps only the operator's name): the name is resolved exactly as for a
 * scraper deal, so writers (admins / branch managers) auto-link the operator and everyone else gets it blank plus a warning.
 */
async function resolveOperatorByName(name: string | null, scope: Scope, warnings: string[]): Promise<string | null> {
  if (!name?.trim()) return null;
  const ids = await jsonMapperService.mapJsonToIds({ tourOperator: name }, scope.orgId, scope.userId, canWriteOperators(scope));
  warnings.push(...ids.warnings);
  return ids.tourOperatorId || null;
}

/** The Package Holiday type, looked up only when it is needed (a scraper deal, or a form with no usable holiday type). */
async function packageHolidayType(): Promise<{ id: string; name: string }> {
  const row = await packageTypeSettingsService.findByName(COMMUNITY_HOLIDAY_TYPE_NAME);
  if (!row) throw new AppError(`The "${COMMUNITY_HOLIDAY_TYPE_NAME}" holiday type is not set up`, 500);
  return { id: row.id, name: row.name };
}

/** The form's own holiday type (it decides the quote's shape), else Package Holiday. */
async function formHolidayType(saved: Record<string, unknown>): Promise<{ id: string; name: string }> {
  const id = typeof saved.packageType === "string" ? saved.packageType : "";
  if (!id) return packageHolidayType();
  try {
    const row = await packageTypeSettingsService.findById(id);
    return { id: row.id, name: row.name };
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return packageHolidayType();
    throw err;
  }
}

/**
 * The agency's commission % for the resolved operator (org <-> operator link). No operator: null and no warning (the blank-operator
 * warning already says so). An operator whose rate is not set: null plus one plain warning.
 */
async function resolveCommissionPercent(operatorId: string | null, scope: Scope, warnings: string[]): Promise<number | null> {
  if (!operatorId) return null;
  const link = await tourOperatorLinkService.getOperatorCommission(scope.orgId, operatorId);
  if (link?.percentage == null) {
    warnings.push(`No commission rate is set for ${link?.name ?? "the tour operator"}, so commission was left at 0.`);
    return null;
  }
  return link.percentage;
}

/** The create-quote payload for the post: a Deal finder's saved form, or a scraper deal mapped like Import Deal. */
async function buildMapping(post: CommunityPost, scope: Scope, imageUrls: readonly string[]): Promise<CommunityQuoteMapping> {
  const saved = post.form_values;
  if (saved && Object.keys(saved).length > 0) {
    const warnings: string[] = [];
    const formOperatorId = typeof saved.tourOperatorId === "string" ? saved.tourOperatorId : "";
    const operatorId = formOperatorId ? await resolveFormOperator(formOperatorId, scope, warnings) : await resolveOperatorByName(post.tour_operator, scope, warnings);
    const holidayType = await formHolidayType(saved);
    const percent = await resolveCommissionPercent(operatorId, scope, warnings);
    const mapping = buildQuoteFromFormValues(post, saved, holidayType, imageUrls, operatorId, percent);
    return { payload: mapping.payload, warnings: [...warnings, ...mapping.warnings] };
  }
  // Like Import Deal, this may add missing catalogue rows (country, hotel, airport, and for admins / branch managers the tour
  // operator itself) and link the operator to the agency. That is accepted: the copy needs real ids, and the mapper's warnings
  // ("Created new ...", "Added ... to your tour operators") are returned to the agent.
  const ids = await jsonMapperService.mapJsonToIds(ingestMapperInput(post), scope.orgId, scope.userId, canWriteOperators(scope));
  const rateWarnings: string[] = [];
  const percent = await resolveCommissionPercent(ids.tourOperatorId || null, scope, rateWarnings);
  const mapping = buildQuoteFromIngest(post, ids, (await packageHolidayType()).id, imageUrls, percent);
  return { payload: mapping.payload, warnings: [...mapping.warnings, ...rateWarnings] };
}

export const communityPostService = {
  /** The shared feed: active posts whose travel date has not passed. addedPostId is the caller's own copy only. */
  async list(filters: CommunityPostListFilters, scope: ScopeOrTrusted): Promise<CommunityPostPage> {
    const { rows, total, facets, summary } = await communityPostRepository.findVisiblePaginated(filters, scope);
    return { items: rows.map(toItem), total, page: filters.page, pageSize: filters.pageSize, facets, summary };
  },

  async getById(id: string, scope: ScopeOrTrusted): Promise<CommunityPostItem> {
    const row = await communityPostRepository.findVisibleRowById(id, scope);
    if (!row) throw new AppError(NOT_AVAILABLE, 404);
    return toItem(row);
  },

  /**
   * "Add to social posts": makes a normal social (free) quote in the caller's agency and shop from the post, with its
   * photos copied into the agency's own quote-images/, then generates the quote's post server-side exactly as "Generate post"
   * does. Same roles as creating a general post (homeworkers refused). Once per shop: a repeat (or a lost race) answers with
   * the existing copy; a copy whose quote was deleted frees the slot. A deal with no travel date or a non-GBP price is a 422.
   * The tour operator follows Import Deal: admins and branch managers auto-link a new one, others get it blank plus a warning.
   * A quote is free (no client), so no money figure, pipeline or Trip Explorer count includes it.
   */
  async addToSocial(id: string, scope: Scope): Promise<AddToSocialResult> {
    const post = await communityPostRepository.findVisibleById(id);
    if (!post) throw new AppError(NOT_AVAILABLE, 404);

    // The role, agency and shop rules (assertCanCreateGeneralPost) are applied by the social post service, once.
    const existing = await socialPostService.findCommunityCopy(post.id, scope);
    if (existing) {
      return { postId: existing.id, quoteId: existing.quote_id ?? null, alreadyAdded: true, generationFailed: false, warnings: [] };
    }
    if (!scope.userId) throw new AppError("Authentication required", 401);
    assertCommunityPostUsable(post);
    // A copy that never went live (a crash between its stamped post and its activation) is discarded through the quote
    // service first, so the release below frees the slot and a retry can add again.
    for (const staleQuoteId of await socialPostService.findStaleCommunityCopyQuoteIds(post.id, scope)) {
      await discardQuote(staleQuoteId, scope);
    }
    await socialPostService.releaseDeletedCommunityCopies(post.id, scope);

    const warnings: string[] = [];
    const copies = await copyCommunityImagesToQuote(post.images);
    if (copies.skipped > 0) {
      warnings.push(copies.skipped === 1 ? "One photo could not be copied and was left out." : `${copies.skipped} photos could not be copied and were left out.`);
    }

    let quoteId: string | null = null;
    try {
      const mapping = await buildMapping(post, scope, copies.urls);
      warnings.push(...mapping.warnings);
      // The copy is created INACTIVE and without linking its photos into the shared hotel / lodge libraries. It goes live
      // only after its stamped post exists, so there is no moment (or crash case) where an unstamped copy is public.
      const created = await newQuoteService.createSocialQuote(scope.userId, mapping.payload, scope, { linkImagesToInventory: false });
      quoteId = created.id;
      const card = await newQuoteService.getFreeQuoteCard(created.id, scope, { includeInactive: true });
      const result = await socialPostService.generateCommunityQuotePost(created.id, scope, post, card);
      if (result.lostRace) {
        // Another request for this shop won the slot: this quote and its photo copies are not needed.
        await discardQuote(created.id, scope);
        await removeCopiedQuoteImages(copies.urls);
        return { postId: result.deal.id, quoteId: result.deal.quote_id ?? null, alreadyAdded: true, generationFailed: false, warnings: [] };
      }
      await newQuoteService.activateFreeQuote(created.id, scope);
      activityLogService.recordEntity(
        { orgId: scope.orgId, userId: scope.userId, impersonating: scope.impersonating },
        "community_post.added",
        { type: "community_post", id: post.id, label: post.title },
        { metadata: { postId: result.deal.id, quoteId: created.id, generationFailed: result.generationFailed } },
      );
      return { postId: result.deal.id, quoteId: created.id, alreadyAdded: false, generationFailed: result.generationFailed, warnings };
    } catch (err) {
      if (quoteId) await discardQuote(quoteId, scope);
      await removeCopiedQuoteImages(copies.urls);
      throw err;
    }
  },

  /** Super Admin: every post in every status. */
  async adminList(filters: CommunityPostAdminFilters): Promise<CommunityPostAdminPage> {
    const { rows, total } = await communityPostRepository.findAllPaginated(filters);
    return { items: rows.map(toAdminItem), total, page: filters.page, pageSize: filters.pageSize };
  },

  /** Super Admin: hide or unhide. A withdrawn post is its source's to bring back, so it is refused here. */
  async adminSetStatus(id: string, status: Extract<CommunityPostStatus, "active" | "hidden">): Promise<{ id: string; status: CommunityPostStatus }> {
    const post = await communityPostRepository.findById(id);
    if (!post) throw new AppError("Community post not found", 404);
    // A hidden post that was also removed (withdrawal time set) stays gone: unhiding it would bring a removed deal back.
    if (post.status === "withdrawn" || (status === "active" && post.withdrawn_at)) throw new AppError("This post was withdrawn at its source and cannot be changed here", 409);
    if (post.status === status) return { id: post.id, status: post.status };
    // One conditional UPDATE (never on a withdrawn post): no row = the source withdrew it between the read and the write.
    const updated = await communityPostRepository.updateStatus(id, status);
    if (!updated) throw new AppError("This post was withdrawn at its source and cannot be changed here", 409);
    return { id: updated.id, status: updated.status };
  },
};
