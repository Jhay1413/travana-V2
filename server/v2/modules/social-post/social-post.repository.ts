import { db } from "../../config/database";
import { notTestDealCond } from "../../utils/live-booking";
import { buildPartitionCond, type ScopeOrTrusted } from "../../utils/scope-conditions";
import type { Scope } from "../../utils/scope";
import {
  travel_deal,
  quote,
  transaction,
  quote_accomodation,
  accomodation_list,
  quoteImages,
  deal_images,
  organization,
  user,
  branchMembers,
  branches,
  community_posts,
} from "@shared/schema";
import type { TravelDeal, InsertTravelDeal } from "@shared/schema";
import { communitySourceWarningSql } from "../../utils/community-source-warning";
import type {
  CommunitySourceWarning,
  GeneralPostFilters,
  GeneralPostListRow,
  GeneralPostStatus,
  GeneralPostStatusCounts,
  NewGeneralPost,
  OrganizationBranding,
} from "./social-post.types";
import { and, asc, desc, eq, getTableColumns, gte, isNotNull, isNull, lte, sql, type AnyColumn, type SQL } from "drizzle-orm";

/** Derived status of a general post (never stored): same semantics as the free-quote board filter. */
function buildGeneralStatusCondition(status: GeneralPostStatus): SQL {
  switch (status) {
    case "draft":
      return sql`${travel_deal.onlySocialsId} IS NULL`;
    case "scheduled":
      return sql`(${travel_deal.onlySocialsId} IS NOT NULL AND ${travel_deal.postSchedule} >= now())`;
    case "posted":
      return sql`(${travel_deal.onlySocialsId} IS NOT NULL AND (${travel_deal.postSchedule} < now() OR ${travel_deal.postSchedule} IS NULL))`;
  }
}

/**
 * Who may see a general post (quote_id IS NULL), on the travel_deal columns themselves. Same rules as free quotes
 * (buildTransactionScopeConds): trusted caller and platform admin are unrestricted; everyone else is confined to
 * their agency; agents and branch managers also to their own shop (fail closed with no shop); the shop/homeworker
 * partition is layered on. Org admins and social media managers are agency-wide.
 */
export function buildGeneralScopeConds(scope: ScopeOrTrusted): SQL[] {
  const conds: SQL[] = [isNull(travel_deal.quote_id)];
  if (scope.orgId === null) return conds;
  const s = scope as Scope;
  if (s.orgRole === "platform_admin") return conds;
  conds.push(eq(travel_deal.org_id, s.orgId));
  if (s.orgRole === "branch_manager" || s.orgRole === "agent") {
    conds.push(s.branchId ? eq(travel_deal.branch_id, s.branchId) : sql`false`);
  }
  const partition = buildPartitionCond(s, travel_deal.branch_id, travel_deal.created_by);
  if (partition) conds.push(partition);
  return conds;
}

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";

/**
 * "Added by MY shop": the exact slot the unique index guards (agency + shop, a missing shop being its own slot), for every
 * role. Null when the caller has no agency, so nothing ever matches (a platform admin outside any agency sees no copies).
 */
function communityCopyShopCond(scope: ScopeOrTrusted): SQL | null {
  if (scope.orgId === null) return null;
  const s = scope as Scope;
  if (!s.orgId) return null;
  return and(
    eq(travel_deal.org_id, s.orgId),
    sql`coalesce(${travel_deal.branch_id}, ${ZERO_UUID}::uuid) = coalesce(${s.branchId ?? null}::uuid, ${ZERO_UUID}::uuid)`,
  ) ?? null;
}

/** A copy that still counts: a general-post copy, or one whose quote has not been deleted. */
export function liveCopyCond(): SQL {
  return sql`(${travel_deal.quote_id} IS NULL OR NOT EXISTS (SELECT 1 FROM ${quote} WHERE ${quote.id} = ${travel_deal.quote_id} AND (${quote.deleted_at} IS NOT NULL OR ${staleInactiveQuoteCond()})))`;
}

/** A community copy is created inactive and goes live within seconds; one still inactive after this long never finished (a crash). */
export const COMMUNITY_STALE_COPY_MINUTES = 10;

/** The quote is still inactive and was created more than COMMUNITY_STALE_COPY_MINUTES ago. */
function staleInactiveQuoteCond(): SQL {
  return sql`(${quote.is_active} = false AND ${quote.date_created} < now() - make_interval(mins => ${COMMUNITY_STALE_COPY_MINUTES}))`;
}

/** "Added by MY shop" for copies that still count: one whose quote was deleted frees the slot. */
export function communityCopySlotCond(scope: ScopeOrTrusted): SQL | null {
  const shop = communityCopyShopCond(scope);
  return shop ? and(shop, liveCopyCond()) ?? null : null;
}

/** Correlated subquery: the id of the caller's shop copy of `communityPostId` (a community_posts.id column), or NULL. */
export function communityCopyIdSql(communityPostId: AnyColumn, scope: ScopeOrTrusted): SQL<string | null> {
  const slot = communityCopySlotCond(scope);
  if (!slot) return sql<string | null>`NULL`;
  return sql<string | null>`(SELECT ${travel_deal.id} FROM ${travel_deal} WHERE ${and(eq(travel_deal.community_post_id, communityPostId), slot)} ORDER BY ${travel_deal.created_at} ASC, ${travel_deal.id} ASC LIMIT 1)`;
}

/**
 * Correlated subquery: the quote id of the caller's shop copy of `communityPostId`, or NULL (also NULL for a legacy
 * general-post copy, which has no quote).
 */
export function communityCopyQuoteIdSql(communityPostId: AnyColumn, scope: ScopeOrTrusted): SQL<string | null> {
  const slot = communityCopySlotCond(scope);
  if (!slot) return sql<string | null>`NULL`;
  return sql<string | null>`(SELECT ${travel_deal.quote_id} FROM ${travel_deal} WHERE ${and(eq(travel_deal.community_post_id, communityPostId), slot)} ORDER BY ${travel_deal.created_at} ASC, ${travel_deal.id} ASC LIMIT 1)`;
}

/** Correlated EXISTS: the caller's shop already has a copy of `communityPostId`. */
export function communityCopyExistsSql(communityPostId: AnyColumn, scope: ScopeOrTrusted): SQL {
  const slot = communityCopySlotCond(scope);
  if (!slot) return sql`false`;
  return sql`EXISTS (SELECT 1 FROM ${travel_deal} WHERE ${and(eq(travel_deal.community_post_id, communityPostId), slot)})`;
}

function buildGeneralFilterConds(filters: Pick<GeneralPostFilters, "search" | "from" | "to">): SQL[] {
  const conds: SQL[] = [];
  const term = filters.search?.trim().toLowerCase();
  if (term) {
    const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(sql`(LOWER(${travel_deal.title}) LIKE ${pattern} OR LOWER(${travel_deal.post}) LIKE ${pattern})`);
  }
  if (filters.from) conds.push(gte(travel_deal.postSchedule, new Date(filters.from)));
  if (filters.to) conds.push(lte(travel_deal.postSchedule, new Date(filters.to)));
  return conds;
}

/** Columns of a general-post card (list and single read). Joined with user, branches and community_posts. */
const generalListColumns = {
  id: travel_deal.id,
  title: travel_deal.title,
  post: travel_deal.post,
  post_images: travel_deal.post_images,
  onlySocialsId: travel_deal.onlySocialsId,
  postSchedule: travel_deal.postSchedule,
  only_socials_targets: travel_deal.only_socials_targets,
  created_at: travel_deal.created_at,
  created_by: travel_deal.created_by,
  creator_name: user.name,
  branch_id: travel_deal.branch_id,
  branch_name: branches.name,
  community_post_id: travel_deal.community_post_id,
  // Only a community copy can carry a warning: its source was withdrawn/hidden, or its content changed after the copy was made.
  communitySourceWarning: communitySourceWarningSql(),
};

export const socialPostRepository = {
  async create(data: InsertTravelDeal): Promise<TravelDeal> {
    const [result] = await db.insert(travel_deal).values(data).returning();
    return result;
  },

  /** The quote's post, with the community-source warning when it is a community copy. */
  async findByQuoteId(quoteId: string): Promise<(TravelDeal & { communitySourceWarning: CommunitySourceWarning | null }) | undefined> {
    const [result] = await db
      .select({ ...getTableColumns(travel_deal), communitySourceWarning: communitySourceWarningSql() })
      .from(travel_deal)
      .leftJoin(community_posts, eq(travel_deal.community_post_id, community_posts.id))
      .where(eq(travel_deal.quote_id, quoteId))
      .orderBy(desc(travel_deal.created_at))
      .limit(1);
    return result;
  },

  /** A general post: no quote, stamped with its own agency, shop and creator. */
  async createGeneral(data: NewGeneralPost): Promise<TravelDeal> {
    const [result] = await db
      .insert(travel_deal)
      .values({
        quote_id: null,
        title: data.title,
        post: data.post,
        org_id: data.orgId,
        branch_id: data.branchId,
        created_by: data.createdBy,
        ...(data.postImages !== undefined ? { post_images: data.postImages } : {}),
        ...(data.communityPostId ? { community_post_id: data.communityPostId, community_source_content_at: data.communitySourceContentAt ?? null } : {}),
      })
      .returning();
    return result;
  },

  /**
   * The caller's own copy of a community post: the one in THEIR shop slot (agency + shop; a caller with no shop is the
   * agency's shop-less slot), whatever their role. Null when they have no agency (e.g. a platform admin outside any agency).
   */
  async findCommunityCopyForSlot(communityPostId: string, scope: ScopeOrTrusted): Promise<TravelDeal | null> {
    const slot = communityCopySlotCond(scope);
    if (!slot) return null;
    const [row] = await db
      .select()
      .from(travel_deal)
      .where(and(eq(travel_deal.community_post_id, communityPostId), slot))
      .orderBy(asc(travel_deal.created_at), asc(travel_deal.id))
      .limit(1);
    return row ?? null;
  },

  /**
   * Ids of the not-yet-deleted quotes of the caller's shop copies of a community post that never went live (still inactive
   * after COMMUNITY_STALE_COPY_MINUTES). The caller soft-deletes them through the quote service, then releases the slot.
   */
  async findStaleCommunityCopyQuoteIds(communityPostId: string, scope: ScopeOrTrusted): Promise<string[]> {
    const shop = communityCopyShopCond(scope);
    if (!shop) return [];
    const rows = await db
      .select({ quoteId: quote.id })
      .from(travel_deal)
      .innerJoin(quote, eq(travel_deal.quote_id, quote.id))
      .where(and(eq(travel_deal.community_post_id, communityPostId), shop, isNull(quote.deleted_at), staleInactiveQuoteCond()));
    return rows.map((r) => r.quoteId);
  },

  /**
   * Frees the caller's shop slot for a community post whose copy's quote was deleted: the old post stops pointing at the
   * community post (the unique index would otherwise refuse a new copy). Copies that still count are never touched.
   */
  async releaseDeletedCommunityCopies(communityPostId: string, scope: ScopeOrTrusted): Promise<number> {
    const shop = communityCopyShopCond(scope);
    if (!shop) return 0;
    const released = await db
      .update(travel_deal)
      .set({ community_post_id: null, community_source_content_at: null })
      .where(and(
        eq(travel_deal.community_post_id, communityPostId),
        shop,
        sql`NOT ${liveCopyCond()}`,
      ))
      .returning({ id: travel_deal.id });
    return released.length;
  },

  /** The general post with this id when the caller may see it, else null (other agency, other shop, or not a general post). */
  async findGeneralInScope(id: string, scope: ScopeOrTrusted): Promise<TravelDeal | null> {
    const [row] = await db
      .select()
      .from(travel_deal)
      .where(and(eq(travel_deal.id, id), ...buildGeneralScopeConds(scope)))
      .limit(1);
    return row ?? null;
  },

  /** One general post as a card row when the caller may see it, else null (other agency, other shop, or not a general post). */
  async findGeneralRowInScope(id: string, scope: ScopeOrTrusted): Promise<GeneralPostListRow | null> {
    const [row] = await db
      .select(generalListColumns)
      .from(travel_deal)
      .leftJoin(user, eq(travel_deal.created_by, user.id))
      .leftJoin(branches, eq(travel_deal.branch_id, branches.id))
      .leftJoin(community_posts, eq(travel_deal.community_post_id, community_posts.id))
      .where(and(eq(travel_deal.id, id), ...buildGeneralScopeConds(scope)))
      .limit(1);
    return row ?? null;
  },

  /** One page of general posts the caller may see, newest first, with creator and shop names for the card. */
  async findGeneralPaginated(filters: GeneralPostFilters, scope: ScopeOrTrusted): Promise<{ rows: GeneralPostListRow[]; total: number }> {
    const where = and(
      ...buildGeneralScopeConds(scope),
      ...buildGeneralFilterConds(filters),
      filters.status ? buildGeneralStatusCondition(filters.status) : undefined,
    );
    const [rows, [count]] = await Promise.all([
      db
        .select(generalListColumns)
        .from(travel_deal)
        .leftJoin(user, eq(travel_deal.created_by, user.id))
        .leftJoin(branches, eq(travel_deal.branch_id, branches.id))
        .leftJoin(community_posts, eq(travel_deal.community_post_id, community_posts.id))
        .where(where)
        .orderBy(desc(travel_deal.created_at), desc(travel_deal.id))
        .limit(filters.limit)
        .offset(filters.page * filters.limit),
      db.select({ total: sql<number>`count(*)::int` }).from(travel_deal).where(where),
    ]);
    return { rows, total: Number(count?.total ?? 0) };
  },

  /** Derived-status counts over the same visible set (honours search and date range, not the status filter). */
  async countGeneralByStatus(filters: Pick<GeneralPostFilters, "search" | "from" | "to">, scope: ScopeOrTrusted): Promise<GeneralPostStatusCounts> {
    const [row] = await db
      .select({
        total: sql<number>`count(*)::int`,
        draft: sql<number>`(count(*) FILTER (WHERE ${buildGeneralStatusCondition("draft")}))::int`,
        scheduled: sql<number>`(count(*) FILTER (WHERE ${buildGeneralStatusCondition("scheduled")}))::int`,
        posted: sql<number>`(count(*) FILTER (WHERE ${buildGeneralStatusCondition("posted")}))::int`,
      })
      .from(travel_deal)
      .where(and(...buildGeneralScopeConds(scope), ...buildGeneralFilterConds(filters)));
    return {
      total: Number(row?.total ?? 0),
      draft: Number(row?.draft ?? 0),
      scheduled: Number(row?.scheduled ?? 0),
      posted: Number(row?.posted ?? 0),
    };
  },

  async findById(id: string): Promise<TravelDeal | undefined> {
    const [result] = await db
      .select()
      .from(travel_deal)
      .where(eq(travel_deal.id, id))
      .limit(1);
    return result;
  },

  async findByIdWithOrg(id: string) {
    // Scope by the transaction's org rather than the client's — marketing/social
    // deals often have no client, which would otherwise leave the org null.
    // A general post (no quote) carries its own org and shop on the row itself.
    const [result] = await db
      .select({
        id: travel_deal.id,
        quote_id: travel_deal.quote_id,
        orgId: sql<string | null>`COALESCE(${travel_deal.org_id}, ${transaction.org_id})`,
        branchId: sql<string | null>`COALESCE(${travel_deal.branch_id}, ${transaction.branch_id})`,
      })
      .from(travel_deal)
      .leftJoin(quote, eq(travel_deal.quote_id, quote.id))
      .leftJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(eq(travel_deal.id, id))
      .limit(1);
    return result ?? null;
  },

  async quoteBelongsToOrg(quoteId: string, orgId: string, scope?: ScopeOrTrusted): Promise<boolean> {
    // Scope by transaction.org_id (the canonical pattern) rather than the client's
    // org — free/marketing quotes used for social posts often have no client, so a
    // client join would wrongly exclude them.
    const [row] = await db
      .select({ id: quote.id })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(and(
        eq(quote.id, quoteId),
        eq(transaction.org_id, orgId),
        scope ? buildPartitionCond(scope, transaction.branch_id, transaction.user_id) : undefined,
      ))
      .limit(1);
    return !!row;
  },

  async findOrgIdForQuote(quoteId: string): Promise<string | null> {
    // Auto-created free social copies are stored with transaction.org_id = null,
    // so fall back to the creating user's org (user.org_id, else their first
    // active branch membership) — otherwise branding (the "To Book" block) is lost.
    const [row] = await db
      .select({
        orgId: sql<string | null>`COALESCE(
          ${transaction.org_id},
          ${user.orgId},
          (SELECT bm.org_id FROM ${branchMembers} bm
           WHERE bm.user_id = ${transaction.user_id} AND bm.is_active = true
           ORDER BY bm.joined_at ASC
           LIMIT 1)
        )`,
      })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .leftJoin(user, eq(transaction.user_id, user.id))
      .where(eq(quote.id, quoteId))
      .limit(1);
    return row?.orgId ?? null;
  },

  async findPassengerCountsForQuote(
    quoteId: string,
  ): Promise<{ adults: number | null; children: number | null } | null> {
    const [row] = await db
      .select({ adults: quote.adult, children: quote.child })
      .from(quote)
      .where(eq(quote.id, quoteId))
      .limit(1);
    return row ?? null;
  },

  /** Batch, org-agnostic projection of SCHEDULED deals for the embeddings
   *  backfill script. "Scheduled" = onlySocialsId set (same definition the
   *  social-posts board uses). Requires a non-null transaction.org_id since
   *  ai_embeddings rows must be org-scoped, and excludes test transactions.
   *  Includes the quote's primary hotel name (scalar subquery — a join would
   *  duplicate rows for multi-accommodation quotes). Ordered by created_at
   *  for stable paging. */
  async findScheduledDealEmbeddingRows(
    offset: number,
    limit: number,
  ): Promise<Array<{ deal: TravelDeal; orgId: string; hotelName: string | null }>> {
    const rows = await db
      .select({
        deal: travel_deal,
        orgId: transaction.org_id,
        // Table objects interpolated (NOT hand-written names) so the real DB
        // table names resolve — e.g. accomodation_list lives in the DB as
        // "accomodation_list_table".
        hotelName: sql<string | null>`(
          SELECT al.name FROM ${quote_accomodation} qa
          LEFT JOIN ${accomodation_list} al ON qa.accomodation_id = al.id
          WHERE qa.quote_id = ${travel_deal.quote_id}
          ORDER BY qa.is_primary DESC NULLS LAST
          LIMIT 1
        )`,
      })
      .from(travel_deal)
      .innerJoin(quote, eq(travel_deal.quote_id, quote.id))
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(
        and(
          isNotNull(travel_deal.onlySocialsId),
          notTestDealCond(),
          isNotNull(transaction.org_id),
        ),
      )
      .orderBy(travel_deal.created_at, travel_deal.id)
      .limit(limit)
      .offset(offset);
    return rows.map((r) => ({ deal: r.deal, orgId: r.orgId as string, hotelName: r.hotelName ?? null }));
  },

  /** The quote's primary accommodation name, for the deal-embedding sync hook. */
  async findPrimaryAccommodationNameForQuote(quoteId: string): Promise<string | null> {
    const [row] = await db
      .select({ name: accomodation_list.name })
      .from(quote_accomodation)
      .leftJoin(accomodation_list, eq(quote_accomodation.accomodation_id, accomodation_list.id))
      .where(eq(quote_accomodation.quote_id, quoteId))
      .orderBy(desc(quote_accomodation.is_primary))
      .limit(1);
    return row?.name ?? null;
  },

  async findOrganizationBrandingById(orgId: string): Promise<OrganizationBranding | null> {
    const [row] = await db
      .select({ name: organization.name, settings: organization.settings })
      .from(organization)
      .where(eq(organization.id, orgId))
      .limit(1);
    if (!row) return null;
    return { name: row.name, settings: (row.settings as Record<string, unknown>) ?? {} };
  },

  /** Undefined when the row no longer exists (e.g. a general post deleted while it was being scheduled). */
  async update(id: string, data: Partial<InsertTravelDeal>): Promise<TravelDeal | undefined> {
    const [result] = await db
      .update(travel_deal)
      .set(data)
      .where(eq(travel_deal.id, id))
      .returning();
    return result;
  },

  /**
   * Removes a general post that is still an unscheduled draft, decided in SQL so a schedule that lands in between
   * cannot be undone by a stale check. Returns how many rows went (0 = gone, scheduled, or not a general post).
   */
  async deleteGeneral(id: string): Promise<number> {
    const removed = await db
      .delete(travel_deal)
      .where(and(eq(travel_deal.id, id), isNull(travel_deal.quote_id), isNull(travel_deal.onlySocialsId)))
      .returning({ id: travel_deal.id });
    return removed.length;
  },

  /** True when this id is a general post (a travel_deal with no quote). */
  async isGeneralPostId(id: string): Promise<boolean> {
    const [row] = await db
      .select({ id: travel_deal.id })
      .from(travel_deal)
      .where(and(eq(travel_deal.id, id), isNull(travel_deal.quote_id)))
      .limit(1);
    return !!row;
  },

  async findAll(): Promise<TravelDeal[]> {
    return await db.select().from(travel_deal);
  },

  /**
   * The quote's own gallery, resolved exactly the way the quote view/edit
   * screen resolves it (quote.repository findWithDetails): quote_images first,
   * falling back to this quote's legacy deal_images rows, deduped by URL and
   * ordered by position.
   *
   * The shared accommodation/lodge/park libraries are deliberately NOT merged
   * in. Uploads are copied into those libraries on save (quote.service
   * saveImagesToAccommodation/saveImagesToLodge) as separate rows, so reading
   * them back here returned the same photo two or three times — once per
   * library — and the composer auto-selects everything, so each copy was
   * uploaded to OnlySocials as its own media item.
   */
  async isTestTransactionForQuote(quoteId: string): Promise<boolean> {
    const [row] = await db
      .select({ is_test: transaction.is_test })
      .from(quote)
      .innerJoin(transaction, eq(quote.transaction_id, transaction.id))
      .where(eq(quote.id, quoteId))
      .limit(1);
    return !!row?.is_test;
  },

  async findAllImagesForQuote(quoteId: string): Promise<Array<{ url: string; name: string; source: string; isPrimary: boolean }>> {
    const [ownImages, legacyDealImages, displayName] = await Promise.all([
      db
        .select({ url: quoteImages.url, isPrimary: quoteImages.isPrimary })
        .from(quoteImages)
        .where(eq(quoteImages.quoteId, quoteId))
        .orderBy(asc(quoteImages.position), asc(quoteImages.id)),
      // Legacy fallback: deal_images owned by this quote (owner_id = quote id),
      // used only when the quote has no quote_images rows.
      db
        .select({ url: deal_images.image_url, isPrimary: deal_images.isPrimary })
        .from(deal_images)
        .where(eq(deal_images.owner_id, quoteId)),
      this.findPrimaryAccommodationNameForQuote(quoteId),
    ]);

    const rows = ownImages.length > 0 ? ownImages : legacyDealImages;

    const seen = new Set<string>();
    const images: Array<{ url: string; name: string; source: string; isPrimary: boolean }> = [];
    for (const row of rows) {
      if (!row.url || seen.has(row.url)) continue;
      seen.add(row.url);
      images.push({
        url: row.url,
        name: displayName || "Quote",
        source: "quote",
        isPrimary: row.isPrimary ?? false,
      });
    }
    return images;
  },
};
