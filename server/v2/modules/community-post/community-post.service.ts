import { AppError } from "../../utils/error-handler";
import type { Scope } from "../../utils/scope";
import type { ScopeOrTrusted } from "../../utils/scope-conditions";
import type { CommunityPostStatus } from "@shared/schema";
import { activityLogService } from "../activity-log/activity-log.service";
import { socialPostService } from "../social-post/social-post.service";
import { communityPostRepository } from "./community-post.repository";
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
    priceBasis: row.price_basis === "pp" || row.price_basis === "total" ? row.price_basis : null,
    currency: row.currency,
    dealUrl: row.deal_url,
    images: row.images.map((image) => ({ url: image.url })),
    createdAt: row.created_at.toISOString(),
    addedPostId: row.added_post_id,
  };
}

function toAdminItem(row: CommunityPostAdminRow): CommunityPostAdminItem {
  return {
    // No agency's copy is ever exposed on the Super Admin list.
    ...toItem({ ...row, added_post_id: null }),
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

export const communityPostService = {
  /** The shared feed: active posts whose travel date has not passed. addedPostId is the caller's own copy only. */
  async list(filters: CommunityPostListFilters, scope: ScopeOrTrusted): Promise<CommunityPostPage> {
    const { rows, total } = await communityPostRepository.findVisiblePaginated(filters, scope);
    return { items: rows.map(toItem), total, page: filters.page, pageSize: filters.pageSize };
  },

  async getById(id: string, scope: ScopeOrTrusted): Promise<CommunityPostItem> {
    const row = await communityPostRepository.findVisibleRowById(id, scope);
    if (!row) throw new AppError(NOT_AVAILABLE, 404);
    return toItem(row);
  },

  /**
   * Copies the post into the caller's agency and shop as a general post with generated text. Same roles as creating a
   * general post (homeworkers refused). Once per shop: a repeat (or a lost race) answers with the existing post.
   */
  async addToSocial(id: string, scope: Scope): Promise<AddToSocialResult> {
    const post = await communityPostRepository.findVisibleById(id);
    if (!post) throw new AppError(NOT_AVAILABLE, 404);

    // The role, agency and shop rules (assertCanCreateGeneralPost) are applied by the social post service, once.
    const { deal, alreadyAdded, generationFailed } = await socialPostService.createGeneralFromCommunity(scope, post);
    if (!alreadyAdded) {
      activityLogService.recordEntity(
        { orgId: scope.orgId, userId: scope.userId, impersonating: scope.impersonating },
        "community_post.added",
        { type: "community_post", id: post.id, label: post.title },
        { metadata: { postId: deal.id, generationFailed } },
      );
    }
    return { postId: deal.id, alreadyAdded, generationFailed };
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
