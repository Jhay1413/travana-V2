import OpenAI from "openai";
import { format } from "date-fns";
import { socialPostRepository } from "./social-post.repository";
import { usageService } from "../usage/usage.service";
import { AppError } from "../../utils/error-handler";
import {
  scheduleOnlySocialsPost,
  rescheduleOnlySocialsPost,
  deleteOnlySocialsPost,
  uploadMultipleOnlySocialsMedia,
  uploadOnlySocialsMedia,
  uploadMediaFromUrl,
  fetchOnlySocialsPost,
  LEGACY_DEFAULT_ACCOUNT_ID,
} from "../../utils/only-socials";
import { socialSettingsService } from "../social-settings/social-settings.service";
import { isStoredProxyUrl, publicImageKeyFromStoredUrl, presignImageKey, s3KeyFromStoredUrl, SOCIAL_MEDIA_KEY_PREFIX } from "../../utils/image-storage";
import { autoUpscaleService } from "../image-upscale/auto-upscale.service";
import { quoteImageService } from "../quote/quote-image.service";
import { aiEmbeddingsService } from "../ai-embeddings/ai-embeddings.service";
import { buildDealEmbeddingText, buildDealEmbeddingMetadata } from "./deal-embedding";
import type { CommunityPost, OnlySocialsTarget, TravelDeal } from "@shared/schema";
import { isUniqueViolation } from "../../utils/pg-errors";
import { onlySocialsPlainLength, toOnlySocialsBody } from "@shared/social-post-body";
import type { AutoUpscaleItem, AutoUpscaleSkip } from "../image-upscale/image-upscale.types";
import type {
  OnlySocialsMediaUploadResponse,
  OnlySocialsMediaContent,
  OnlySocialsPublishTarget,
  UpdateSocialPostInput,
  OrgSocialContact,
  OrganizationBranding,
  CreateGeneralPostInput,
  GeneralPostFilters,
  GeneralPostListItem,
  GeneralPostListRow,
  GeneralPostPage,
  GeneralPostStatus,
  GeneralPostStatusCounts,
  CommunityQuotePostResult,
  CommunitySourceWarning,
} from "./social-post.types";
import { buildGenerateParams, type GeneratePostParams, type QuoteCardFieldsInput } from "@shared/social/quote-card-fields";
import { hasAnyRole, holdsHomeworkerRole, type Scope } from "../../utils/scope";
import { assertOrderTokens, buildMediaSlots, type MediaSlot } from "./media-order";

type ScopeOrTrusted = Scope | { orgId: null };

/** What auto-upscaling did at schedule time, surfaced so the UI can tell the user. */
export interface AutoUpscaleSummary {
  upscaled: AutoUpscaleItem[];
  skipped: AutoUpscaleSkip[];
}

export interface SchedulePostResult {
  deal: TravelDeal;
  failedImageUrls: string[];
  autoUpscale: AutoUpscaleSummary;
}

// Best-effort vector-store sync for a POSTED deal (fire-and-forget, mirrors
// quote.service#syncFreeQuoteEmbedding): a schedule/reschedule/edit must never
// fail because embedding did. Skips silently when the quote's transaction has
// no org — ai_embeddings rows must be org-scoped.
function syncDealEmbedding(deal: TravelDeal | undefined): void {
  // A deal that vanished meanwhile has nothing to embed. A general post (no quote) is not a bookable deal: it
  // never becomes AI/SendSeven "deal" memory.
  if (!deal) return;
  const quoteId = deal.quote_id;
  if (!quoteId) return;
  void (async () => {
    try {
      const [orgId, hotelName] = await Promise.all([
        socialPostRepository.findOrgIdForQuote(quoteId),
        socialPostRepository.findPrimaryAccommodationNameForQuote(quoteId),
      ]);
      if (!orgId) return;
      await aiEmbeddingsService.syncSource({
        orgId,
        sourceType: "deal",
        sourceId: deal.id,
        content: buildDealEmbeddingText(deal, { hotelName }),
        metadata: buildDealEmbeddingMetadata(deal, { hotelName }),
      });
    } catch (err) {
      console.warn(`[deal-embedding] sync failed (deal=${deal.id}):`, err instanceof Error ? err.message : err);
    }
  })();
}

// Keyed on the deal id alone (globally unique) so cleanup works even when the
// org can't be resolved — an unscheduled deal must not linger as AI context.
function removeDealEmbedding(dealId: string): void {
  void aiEmbeddingsService.removeSourceById("deal", dealId);
}

/** The post's cover: the first ticked photo of its list. */
function firstSelectedUrl(images: readonly { url: string; selected: boolean }[]): string | null {
  return images.find((image) => image.selected)?.url ?? null;
}

function effectiveOrgId(scope: ScopeOrTrusted): string | null {
  if (scope.orgId === null) return null;
  if ((scope as Scope).orgRole === "platform_admin") return null;
  return (scope as Scope).orgId || null;
}

// Cap on concurrent uploads to the external OnlySocials API. Their /media
// endpoint starts answering 500 "Server Error" under parallel load, so stay at 2.
const MEDIA_UPLOAD_CONCURRENCY = 2;

/** Run async tasks with a bounded number in flight at once; results keep input order. */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * OnlySocials fetches media URLs itself (`uploadMediaFromUrl` does a
 * server-side `axios.get(imageUrl)`), so it needs a fully-qualified, publicly
 * reachable URL. Our own S3-backed quote images are stored as relative proxy
 * URLs (`/api/v2/files/img?key=...`) which would fail that fetch, so swap
 * those for a short-lived presigned S3 URL first. Any other URL (external
 * OnlySocials CDN, legacy absolute URLs, etc.) is passed through unchanged.
 */
export async function resolveUploadableUrl(url: string): Promise<string> {
  if (!isStoredProxyUrl(url)) return boundScene7ImageUrl(url);
  // Only public image keys are ever signed: a proxy URL pointing at a private object (client files, HR
  // documents, attachments) or a malformed one is invalid, never passed through or presigned.
  const key = publicImageKeyFromStoredUrl(url);
  if (!key) throw new AppError("Invalid image", 400);
  return presignImageKey(key);
}

/**
 * Adobe Scene7 image servers (e.g. media.jet2.com/is/image/...) serve the
 * full-resolution original when no size params are given, which OnlySocials'
 * media endpoint can choke on. Cap the width; any other URL passes through.
 */
function boundScene7ImageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.includes("/is/image/")) return url;
    if (parsed.searchParams.has("wid") || parsed.searchParams.has("hei")) return url;
    parsed.searchParams.set("wid", "2000");
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Upload new files and quote-image URLs to OnlySocials and return the full
 * ordered list of media ids, following the order of `slots`. Files and URLs are
 * uploaded through a single bounded-concurrency queue, so total time scales with
 * the slowest few uploads rather than the image count. File upload errors fail
 * the operation; URL fetch/upload errors are skipped, but reported back via
 * `failedUrls` so callers can tell the user which images were dropped.
 */
async function resolveMediaIds(slots: MediaSlot[]): Promise<{ ids: number[]; failedUrls: string[] }> {
  const uploads = slots.filter((slot) => slot.kind !== "existing").length;
  console.log(
    `[SocialPost][timing] resolveMediaIds start: slots=${slots.length} uploads=${uploads} concurrency=${MEDIA_UPLOAD_CONCURRENCY}`,
  );

  const startedAt = Date.now();
  const failedUrls: string[] = [];
  const resolved = await mapWithConcurrency(slots, MEDIA_UPLOAD_CONCURRENCY, async (slot, index) => {
    if (slot.kind === "existing") return slot.id;
    const label = slot.kind === "file" ? `file#${index} (${slot.file.originalname})` : `url#${index} (${slot.url})`;
    const taskStart = Date.now();
    if (slot.kind === "file") {
      const result = await uploadOnlySocialsMedia(slot.file);
      console.log(`[SocialPost][timing]   uploaded ${label} in ${Date.now() - taskStart}ms`);
      return Number(result.id);
    }
    try {
      const uploadableUrl = await resolveUploadableUrl(slot.url);
      const result = await uploadMediaFromUrl(uploadableUrl);
      console.log(`[SocialPost][timing]   uploaded ${label} in ${Date.now() - taskStart}ms`);
      return Number(result.id);
    } catch (err) {
      console.error(`[SocialPost][timing]   FAILED ${label} after ${Date.now() - taskStart}ms:`, err);
      failedUrls.push(slot.url);
      return null;
    }
  });

  const ids = resolved.filter((id): id is number => id !== null);
  console.log(`[SocialPost][timing] resolveMediaIds done: ${ids.length}/${slots.length} in ${Date.now() - startedAt}ms total`);
  return { ids, failedUrls };
}

const INSTAGRAM_MAX_IMAGES = 10;
const INSTAGRAM_MAX_CAPTION = 2200;

function legacyTargets(): OnlySocialsPublishTarget[] {
  return [{ accountId: LEGACY_DEFAULT_ACCOUNT_ID, platform: "facebook" }];
}

/** Stored snapshot -> publish targets; a deal with no snapshot predates the picker (single Facebook Page). */
function storedTargets(deal: TravelDeal): OnlySocialsPublishTarget[] {
  const stored = deal.only_socials_targets;
  if (!stored || stored.length === 0) return legacyTargets();
  return stored.map((t) => ({
    accountId: t.accountId,
    platform: t.platform === "instagram" ? "instagram" : t.platform === "facebook" ? "facebook" : "other",
  }));
}

function toStoredTargets(targets: OnlySocialsPublishTarget[]): OnlySocialsTarget[] {
  return targets.map((t) => ({ accountId: t.accountId, platform: t.platform }));
}

/**
 * Turns the requested account ids (or, when absent, the post's stored targets, then the legacy
 * account) into publish targets. Uses a fresh account list and refuses anything the agency may not
 * post to right now (not allowed, disconnected, platform switched off). Runs before any media upload
 * so a bad selection never half-schedules.
 */
async function resolveTargets(
  requested: number[] | undefined,
  deal: TravelDeal,
  orgId: string | null,
): Promise<OnlySocialsPublishTarget[]> {
  if (requested !== undefined && requested.length === 0) throw new AppError("Choose at least one account to post to", 400);
  const wanted = requested ?? storedTargets(deal).map((t) => t.accountId);
  const unique = Array.from(new Set(wanted));

  const { configured, accounts } = await socialSettingsService.listAccounts(orgId, { force: true });
  if (!configured) throw new AppError("OnlySocials is not set up for this workspace", 503);
  const byId = new Map(accounts.map((a) => [a.id, a]));

  return unique.map((id) => {
    const account = byId.get(id);
    if (!account || !account.selectable) {
      const name = account?.name ?? `Account ${id}`;
      if (requested === undefined) {
        // Saved accounts reused without a picker (Change time, calendar drag and drop): say why, and where to fix it.
        const why = account ? account.unavailableReason ?? "not available" : "not enabled for this agency";
        throw new AppError(`${name}: ${why}. Open the post to change its accounts.`, 422);
      }
      throw new AppError(`${name} is disconnected or not available — reconnect it in OnlySocials or untick it`, 422);
    }
    return { accountId: id, platform: account.platform === "instagram" ? "instagram" : "facebook" };
  });
}

/** Scheduled on OnlySocials with a publish time that has not passed yet. */
function isStillScheduled(deal: TravelDeal): boolean {
  return Boolean(deal.onlySocialsId && deal.postSchedule && new Date(deal.postSchedule).getTime() > Date.now());
}

const SCHEDULED_TEXT_UPDATE_FAILED = "Couldn't update the scheduled post on Facebook/Instagram — nothing was changed";

/**
 * Replaces the text of a scheduled post on OnlySocials, keeping the date/time it already has there, its saved
 * accounts (stored targets, else the legacy account, re-checked against the allow-list) and its current media.
 * The date/time is the wall-clock the caller supplies (`scheduleLocal`, "YYYY-MM-DDTHH:mm" in the workspace's
 * zone as the browser sees it): OnlySocials' GET only returns a UTC `scheduled_at` and the server does not know
 * the workspace timezone, so it never converts one itself.
 * Any failure becomes one clear error; the caller has not saved anything locally yet.
 */
async function pushTextToScheduledPost(
  deal: TravelDeal,
  body: string,
  orgId: string | null,
  scheduleLocal: string | undefined,
): Promise<{ targets: OnlySocialsPublishTarget[] }> {
  const onlySocialsId = deal.onlySocialsId;
  if (!onlySocialsId) throw new AppError("Post has not been scheduled on OnlySocials yet", 400);
  if (!scheduleLocal) {
    throw new AppError(`${SCHEDULED_TEXT_UPDATE_FAILED}. The post's current date and time are missing; reload the page and try again.`, 400);
  }
  // Rules the user can act on (account disconnected, caption too long) keep their own message.
  const refused = (err: AppError) => new AppError(`${SCHEDULED_TEXT_UPDATE_FAILED}. ${err.message}`, err.statusCode);
  const targets = await resolveTargets(undefined, deal, orgId).catch((err: unknown) => {
    throw err instanceof AppError ? refused(err) : err;
  });
  const sentBody = toOnlySocialsBody(body);
  try {
    const remote = await fetchOnlySocialsPost(onlySocialsId);
    const version = remote.versions?.find((v) => v.is_original) ?? remote.versions?.[0];
    const mediaIds = (version?.content?.[0]?.media ?? []).map((m) => m.id);
    try {
      assertInstagramRules(targets, mediaIds.length, sentBody);
    } catch (err) {
      throw err instanceof AppError ? refused(err) : err;
    }
    await rescheduleOnlySocialsPost(onlySocialsId, scheduleLocal, sentBody, mediaIds, targets);
    return { targets };
  } catch (err) {
    if (err instanceof AppError && err.message.startsWith(SCHEDULED_TEXT_UPDATE_FAILED)) throw err;
    console.error("[SocialPost] scheduled text update failed:", err);
    throw new AppError(SCHEDULED_TEXT_UPDATE_FAILED, 502);
  }
}

/** Instagram needs images and has a caption cap; checked after media resolution because URL uploads can drop silently. */
function assertInstagramRules(targets: OnlySocialsPublishTarget[], imageCount: number, sentBody: string): void {
  if (!targets.some((t) => t.platform === "instagram")) return;
  if (imageCount < 1) throw new AppError("Instagram posts need at least one image", 400);
  if (imageCount > INSTAGRAM_MAX_IMAGES) {
    throw new AppError(`Instagram allows up to ${INSTAGRAM_MAX_IMAGES} images; remove ${imageCount - INSTAGRAM_MAX_IMAGES}`, 400);
  }
  const length = onlySocialsPlainLength(sentBody);
  if (length > INSTAGRAM_MAX_CAPTION) {
    throw new AppError(`Instagram captions are limited to ${INSTAGRAM_MAX_CAPTION} characters (this one is ${length})`, 400);
  }
}

/**
 * The org whose allow-list governs a deal's accounts: the deal's own org, never the caller's active org
 * (a platform admin passes the scope check for any agency). Null for trusted internal calls.
 */
async function dealOrgId(dealId: string, scope: ScopeOrTrusted): Promise<string | null> {
  if (scope.orgId === null) return null;
  const scoped = effectiveOrgId(scope);
  if (scoped) return scoped;
  return (await socialPostRepository.findByIdWithOrg(dealId))?.orgId ?? null;
}

const socialUsageKey = (dealId: string, accountId: number) => `social:${dealId}:${accountId}`;

/**
 * Monthly usage: one "social" event per account the post was scheduled to, counted once per deal and account.
 * A trusted scope or one without a user is "Automatic". Never throws: the post is already scheduled.
 */
async function recordSocialUsage(
  dealId: string,
  orgId: string | null,
  targets: OnlySocialsPublishTarget[],
  scope: ScopeOrTrusted,
): Promise<void> {
  try {
    const caller = scope.orgId === null ? null : (scope as Scope);
    const userId = caller?.userId ?? null;
    // A trusted scope has no agency of its own, so the deal's is read.
    const agencyId = orgId ?? (await socialPostRepository.findByIdWithOrg(dealId))?.orgId ?? null;
    for (const target of targets) {
      await usageService.recordUsage({
        orgId: agencyId,
        metric: "social",
        type: target.platform === "facebook" || target.platform === "instagram" ? target.platform : "other",
        source: userId ? "manual" : "auto",
        userId,
        branchId: caller?.branchId ?? null,
        dedupeKey: socialUsageKey(dealId, target.accountId),
      });
    }
  } catch (err) {
    console.error("[SocialPost] could not record usage:", err instanceof Error ? err.message : err);
  }
}

/** Stops counting accounts a post will no longer go out to. Only for a post that has not gone out yet. Never throws. */
async function removeSocialUsage(dealId: string, orgId: string | null, accountIds: number[]): Promise<void> {
  if (accountIds.length === 0) return;
  try {
    const agencyId = orgId ?? (await socialPostRepository.findByIdWithOrg(dealId))?.orgId ?? null;
    if (!agencyId) return;
    await usageService.removeUsageByDedupeKeys(agencyId, "social", accountIds.map((id) => socialUsageKey(dealId, id)));
  } catch (err) {
    console.error("[SocialPost] could not remove usage:", err instanceof Error ? err.message : err);
  }
}

async function assertQuoteInScope(quoteId: string, scope: ScopeOrTrusted) {
  const orgId = effectiveOrgId(scope);
  if (!orgId) return;
  const ok = await socialPostRepository.quoteBelongsToOrg(quoteId, orgId, scope);
  if (!ok) throw new AppError("Quote not found", 404);
}

async function assertDealInScope(dealId: string, scope: ScopeOrTrusted): Promise<TravelDeal> {
  const orgId = effectiveOrgId(scope);
  const deal = await socialPostRepository.findById(dealId);
  if (!deal) throw new AppError("Travel deal not found", 404);
  if (!orgId) return deal;
  const row = await socialPostRepository.findByIdWithOrg(dealId);
  if (!row || row.orgId !== orgId) {
    throw new AppError("Travel deal not found", 404);
  }
  // A general post has no quote: agency, shop and the homeworker partition are checked on its own columns.
  if (!deal.quote_id) {
    if (!(await socialPostRepository.findGeneralInScope(dealId, scope))) throw new AppError("Travel deal not found", 404);
    return deal;
  }
  // A deal inherits the shop/homeworker partition of the quote it was made from.
  if (deal.quote_id && !(await socialPostRepository.quoteBelongsToOrg(deal.quote_id, orgId, scope))) {
    throw new AppError("Travel deal not found", 404);
  }
  return deal;
}

/** Roles that may create and upload for general posts: the ones who run the social board. */
const GENERAL_POST_ROLES = ["platform_admin", "org_admin", "branch_manager", "agent", "social_media_manager"] as const;

/** The agency (and shop) a new general post is stamped with; fails closed when the caller has none. */
export function assertCanCreateGeneralPost(scope: ScopeOrTrusted): Scope {
  if (scope.orgId === null || !(scope as Scope).orgId) throw new AppError("An agency is required to create a general post", 403);
  const s = scope as Scope;
  if (holdsHomeworkerRole(s) || !hasAnyRole(s.orgRoles?.length ? s.orgRoles : [s.orgRole], [...GENERAL_POST_ROLES])) {
    throw new AppError("You do not have permission to create general posts", 403);
  }
  // Same fail-closed rule as the board: an agent or branch manager with no shop could never see the post again.
  if ((s.orgRole === "agent" || s.orgRole === "branch_manager") && !s.branchId) {
    throw new AppError("You need to belong to a shop to create a general post", 403);
  }
  return s;
}

/**
 * Every stored upload ("social-media/<orgId>/...") a post is given (draft photo list, schedule/reschedule image
 * urls) must belong to the post's OWN agency: the resolved org (COALESCE of the row's org and its quote's
 * transaction org), so quote-backed posts are covered too. Other urls and prefixes are not touched here.
 */
async function assertStoredImagesBelongToDealOrg(deal: TravelDeal, urls: readonly string[]): Promise<void> {
  const keys = urls
    .map((url) => s3KeyFromStoredUrl(url))
    .filter((key): key is string => key !== null && key.startsWith(SOCIAL_MEDIA_KEY_PREFIX));
  if (keys.length === 0) return;
  const orgId = deal.org_id ?? (await socialPostRepository.findByIdWithOrg(deal.id))?.orgId ?? null;
  if (!orgId || keys.some((key) => !key.startsWith(`${SOCIAL_MEDIA_KEY_PREFIX}${orgId}/`))) {
    throw new AppError("Invalid image", 400);
  }
}

/** The row vanished (deleted) while the post was being scheduled: take down the OnlySocials post just made. */
async function discardOrphanedOnlySocialsPost(onlySocialsId: string): Promise<AppError> {
  try {
    await deleteOnlySocialsPost(onlySocialsId);
  } catch (err) {
    console.error(`[SocialPost] could not remove orphaned OnlySocials post ${onlySocialsId}:`, err);
  }
  return new AppError("This post was deleted while it was being scheduled, so nothing was published", 409);
}

/** Derived status of a general post: scheduled while its time has not passed, posted once it has (or it has no time). */
export function deriveGeneralStatus(row: Pick<GeneralPostListRow, "onlySocialsId" | "postSchedule">, now: Date = new Date()): GeneralPostStatus {
  if (!row.onlySocialsId) return "draft";
  return row.postSchedule && row.postSchedule.getTime() >= now.getTime() ? "scheduled" : "posted";
}

/** A general post starts blank, so an empty one (no text, no photo) must not reach OnlySocials. */
function assertGeneralPostHasContent(deal: TravelDeal, sentBody: string, imageCount: number): void {
  if (deal.quote_id) return;
  if (imageCount < 1 && onlySocialsPlainLength(sentBody) === 0) {
    throw new AppError("Add some text or a photo before scheduling this post", 400);
  }
}

function getOpenAI(): OpenAI {
  if (!process.env.OPENAI_API_KEY) {
    throw new AppError("OpenAI API key is not configured", 500);
  }
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

const EMOJI_POOLS = {
  tropical: ["🌴", "🌊", "☀️", "🏖️", "🌺"],
  subtitle: ["✨", "🌟", "💫", "⭐", "🎉"],
};

function pickRandomEmoji(pool: string[]): string {
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface PostDeal {
  title: string;
  travelDate: string | null;
  /** Null = unknown: the nights line is left out. */
  nights: number | null;
  boardBasis?: string | null;
  departureAirport?: string | null;
  luggageTransfers?: string | null;
  tourOperator?: string | null;
  price?: string | null;
  familySize?: 3 | 4 | null;
  /** "total" = the price is for the whole party, so it is not labelled "pp". Absent = per person. */
  priceBasis?: "pp" | "total";
}

/** Family deal = exactly 2 adults and 1 or 2 children (infants never count). */
export function familySize(
  adults: number | null | undefined,
  children: number | null | undefined,
): 3 | 4 | null {
  if (adults !== 2) return null;
  if (children === 1) return 3;
  if (children === 2) return 4;
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOptionalString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Derive the branding used in generated posts from the org's row. Contact
 * details live under `organization.settings.social` (a passthrough JSON blob
 * org admins can configure) — if unset, the fields come back null and the
 * caller must omit them rather than fall back to any hardcoded agency.
 */
export function buildOrgSocialContact(org: OrganizationBranding | null): OrgSocialContact {
  const social = org && isRecord(org.settings.social) ? org.settings.social : null;
  const profile = org && isRecord(org.settings.profile) ? org.settings.profile : null;
  return {
    businessName: org?.name?.trim() || null,
    phone: (social ? readOptionalString(social.phone) : null) ?? (profile ? readOptionalString(profile.phone) : null),
    website: social ? readOptionalString(social.website) : null,
    instagramUrl: social ? readOptionalString(social.instagramUrl) : null,
  };
}

const TOUR_OPERATOR_SHORT_NAMES: Record<string, string> = {
  easyjet: "Ejet",
  easyjetholidays: "Ejet",
  jet2: "Jet2",
  jet2holidays: "Jet2",
  jet2holidayscom: "Jet2",
};

/** Shortens well-known tour operator names for posts; unknown names are returned trimmed. */
export function shortTourOperatorName(name: string): string {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return TOUR_OPERATOR_SHORT_NAMES[key] ?? name.trim();
}

/**
 * Builds the "To Book" contact block. Only includes lines for details the org
 * actually has configured; if none are configured the whole block is omitted
 * rather than falling back to any tenant's hardcoded details.
 */
function formatContactBlock(contact: OrgSocialContact): string {
  const hasContactDetails = !!(contact.phone || contact.website || contact.instagramUrl);
  if (!hasContactDetails) return "";

  const lines = ["<br>To Book<br>"];
  if (contact.phone) lines.push(`☎️ Call us on ${contact.phone}<br>`);
  lines.push("💬 Private message<br>");
  lines.push("📍 Pop in and see us<br>");
  if (contact.website) lines.push(`🌐 Visit our website: ${contact.website}<br>`);
  if (contact.instagramUrl) lines.push(`📸 Follow us on Instagram: ${contact.instagramUrl}<br>`);
  return `${lines.join("\n")}\n`;
}

export function formatPostHTML(
  deal: PostDeal,
  subtitle: string,
  resortSummary: string,
  contact: OrgSocialContact
): string {
  const tropicalEmoji = pickRandomEmoji(EMOJI_POOLS.tropical);
  const subtitleEmoji = pickRandomEmoji(EMOJI_POOLS.subtitle);

  const priceSection = !deal.price
    ? ""
    : deal.familySize
      ? `💸 Total cost from £${deal.price} for a Family of ${deal.familySize}<br>`
      : deal.priceBasis === "total"
        ? `💸 Total cost from £${deal.price}<br>`
        : `💸 Total cost from £${deal.price}pp<br>`;
  const contactBlock = formatContactBlock(contact);
  const tourOperatorLine =
    deal.tourOperator && deal.tourOperator !== "N/A" ? `${shortTourOperatorName(deal.tourOperator)}<br>\n` : "";

  // Optional detail lines are only emitted when present, so a missing one never
  // leaves a stray blank line once newlines are treated as line breaks.
  const detailLines = [
    `📅 ${safeDateFormat(deal.travelDate)}<br>`,
    deal.nights ? `🌙 ${deal.nights} Nights<br>` : "",
    deal.boardBasis && deal.boardBasis !== "N/A" ? `🍽️ ${deal.boardBasis}<br>` : "",
    deal.departureAirport && deal.departureAirport !== "N/A" ? `✈️ ${deal.departureAirport}<br>` : "",
    deal.luggageTransfers && deal.luggageTransfers !== "N/A" ? `🧳 ${deal.luggageTransfers} 🚌<br>` : "",
  ].filter(Boolean);

  return `${tropicalEmoji} ${deal.title} ${tropicalEmoji}<br>
${subtitleEmoji} ${subtitle} ${subtitleEmoji}<br>
<br>
${detailLines.join("\n")}
<br>
${priceSection}<br>
${resortSummary}<br>
${tourOperatorLine}${contactBlock}`;
}

async function callOpenAI(prompt: string, systemPrompt: string, maxTokens: number, orgId?: string | null): Promise<string> {
  const models = ["gpt-4o-mini", "gpt-3.5-turbo"];
  for (const model of models) {
    try {
      const response = await getOpenAI().chat.completions.create({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: prompt },
        ],
        max_tokens: maxTokens,
      });
      // Record only the model that actually succeeded — never the failed
      // attempts before it in the fallback loop.
      if (orgId && response.usage) {
        void usageService.recordAiUsage({
          orgId,
          feature: "social_post",
          site: "social-post:generate",
          model,
          usage: {
            promptTokens: response.usage.prompt_tokens,
            completionTokens: response.usage.completion_tokens,
            cachedTokens: response.usage.prompt_tokens_details?.cached_tokens,
            totalTokens: response.usage.total_tokens,
          },
        });
      }
      return response.choices[0]?.message?.content?.trim() ?? "";
    } catch (err: any) {
      if (err?.status === 404 && model !== models[models.length - 1]) continue;
      console.error(`[SocialPost] OpenAI call failed (${model}):`, err?.message ?? err);
      throw err;
    }
  }
  return "";
}

function safeDateFormat(dateStr: string | null | undefined): string {
  if (!dateStr) return "TBC";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "TBC";
    return format(d, "EEE dd MMM yyyy");
  } catch {
    return "TBC";
  }
}

export type { GeneratePostParams };

/** What the post text is built from; both "Generate post" (a quote) and "Add to social posts" (a community post) fill it. */
export interface PostTextInput {
  title: string;
  destination: string;
  /** Null/absent = unknown: the nights line is left out. */
  nights: number | null;
  boardBasis?: string | null;
  departureAirport?: string | null;
  transferType?: string | null;
  travelDate: string | null;
  quoteType?: string;
  lodgeName?: string;
  parkName?: string;
  parkLocation?: string;
  tourOperator?: string | null;
  /** The figure shown after the pound sign, already chosen (per person, total or family total). */
  price: string | null;
  familySize: 3 | 4 | null;
  /** "total" prints "Total cost from £x" with no "pp"; anything else is per person. */
  priceBasis?: "pp" | "total";
}

export interface GeneratedPostText {
  title: string;
  subtitle: string;
  resortSummary: string;
  post: string;
  travelDate: string | null;
  nights: number | null;
  boardBasis: string | null;
  departureAirport: string | null;
  luggageTransfers: string | null;
  price: string | null;
}

/**
 * Writes the subtitle and resort summary with the AI (falling back to fixed text when it fails), then assembles the post
 * with the agency's own "To Book" branding. Shared by generatePost and the community-post copy so both read the same.
 */
async function buildGeneratedPostText(
  input: PostTextInput,
  contact: OrgSocialContact,
  usageOrgId: string | null,
): Promise<{ text: GeneratedPostText; aiFallback: boolean }> {
  const { destination, boardBasis, departureAirport, transferType, quoteType, lodgeName, parkName, parkLocation, tourOperator } = input;
  const safeTitle = input.title?.trim() || "Holiday Deal";
  const safeDestination = destination?.trim() || "Unknown";
  const safeTravelDate = input.travelDate || null;
  // "None" (any case) means no transfer: the post carries no luggage/transfer line for it.
  const luggageTransfers = transferType && transferType.trim().toLowerCase() !== "none" ? transferType : null;
  const isHotTub = quoteType === "hot_tub_break";
  const locationLabel = isHotTub
    ? [parkName, parkLocation].filter(Boolean).join(", ") || safeDestination
    : safeDestination;
  const propertyLabel = isHotTub
    ? [lodgeName, parkName].filter(Boolean).join(" at ") || safeTitle
    : safeTitle;

  const defaultResortSummary = isHotTub
    ? "🛁 Why You'll Love It:<br>🔥 Private hot tub included<br>🛏️ Comfortable lodge accommodation<br>😊 Memorable getaway"
    : "✨ Why You'll Love It:<br>📍 Great destination & atmosphere<br>🏨 Quality accommodation<br>😊 Memorable holiday experience";
  const [subtitleResult, resortSummaryResult] = await Promise.allSettled([
    callOpenAI(
      isHotTub
        ? `Write a short, catchy subtitle (max 10 words) for a hot tub lodge break at "${propertyLabel}" in ${locationLabel}. Make it cosy and romantic. Return ONLY the subtitle text, no quotes.`
        : `Write a short, catchy travel subtitle (max 10 words) for a "${safeTitle}" deal to ${safeDestination}. Return ONLY the subtitle text, no quotes.`,
      "You are a travel copywriter who writes punchy, engaging holiday taglines.",
      30,
      usageOrgId
    ),
    callOpenAI(
      isHotTub
        ? `Write a brief, engaging lodge summary in bullet form for "${propertyLabel}" in ${locationLabel}. Focus on the cosy atmosphere, the hot tub experience, and the setting.

Format:
- First line: "<emoji> Why You'll Love It:" where <emoji> is ONE emoji that best fits this break (for example 🛁 for a hot tub lodge).
- Then 3-4 short bullet lines, each starting with an emoji relevant to THAT line and the location.
- Do not use any fixed or repeated lines; only mention things that are plausible for this specific lodge and location.

NOTE: Use HTML <br> tags between each line. Return ONLY the summary text.`
        : `Write a brief, engaging resort summary in bullet form for "${safeTitle}" in ${safeDestination}. Focus on what makes this destination special, the atmosphere, and key amenities.

Format:
- First line: "<emoji> Why You'll Love It:" where <emoji> is ONE emoji that best fits this destination and deal (for example 🗼 for Paris, 🎢 for Orlando, ⛷️ for a ski trip, 🌴 for a beach resort).
- Then 3-4 short bullet lines, each starting with an emoji relevant to THAT line and the destination.
- Do not use any fixed or forced lines.
- Do NOT mention beaches, sand, sea or golden sands unless the destination is genuinely coastal.

NOTE: Use HTML <br> tags between each line. Return ONLY the summary text.`,
      isHotTub
        ? "You are a travel expert who writes engaging UK lodge and holiday park descriptions."
        : "You are a travel expert who writes engaging resort and hotel descriptions.",
      200,
      usageOrgId
    ),
  ]);

  if (subtitleResult.status === "rejected") console.error("[SocialPost] Subtitle generation failed:", subtitleResult.reason?.message);
  if (resortSummaryResult.status === "rejected") console.error("[SocialPost] Resort summary generation failed:", resortSummaryResult.reason?.message);

  const subtitle = subtitleResult.status === "fulfilled" && subtitleResult.value ? subtitleResult.value : `${safeTitle} — Book Now`;
  // The model is told to use <br> but sometimes returns plain newlines.
  const resortSummary = toOnlySocialsBody(
    resortSummaryResult.status === "fulfilled" && resortSummaryResult.value ? resortSummaryResult.value : defaultResortSummary
  );

  const deal: PostDeal = {
    title: safeTitle,
    travelDate: safeTravelDate,
    nights: input.nights,
    boardBasis: boardBasis || null,
    departureAirport: departureAirport || null,
    luggageTransfers,
    tourOperator: tourOperator?.trim() || null,
    price: input.price,
    familySize: input.familySize,
    priceBasis: input.priceBasis,
  };

  const post = toOnlySocialsBody(formatPostHTML(deal, subtitle, resortSummary, contact));

  return {
    text: {
      title: safeTitle,
      subtitle,
      resortSummary,
      post,
      travelDate: safeTravelDate,
      nights: input.nights,
      boardBasis: boardBasis || null,
      departureAirport: departureAirport || null,
      luggageTransfers,
      price: input.price,
    },
    // True when the AI could not write the subtitle or the summary and the fixed wording was used instead.
    aiFallback: subtitleResult.status === "rejected" || resortSummaryResult.status === "rejected",
  };
}

/** The generated post text for a quote's generate parameters ("Generate post" and the community add share it). */
async function buildQuotePostText(
  params: GeneratePostParams,
  contact: OrgSocialContact,
  passengerCounts: { adults?: number | null; children?: number | null } | null | undefined,
  usageOrgId: string | null,
): Promise<{ text: GeneratedPostText; aiFallback: boolean }> {
  const {
    title,
    destination,
    nights,
    boardBasis,
    departureAirport,
    transferType,
    salesPrice,
    pricePerPerson,
    travelDate,
    quoteType,
    lodgeName,
    parkName,
    parkLocation,
    tourOperator,
  } = params;

  const safeNights = Number.isFinite(Number(nights)) && Number(nights) > 0 ? Number(nights) : 1;

  // Family deals (2 adults + 1-2 children) show the total price; if the total
  // is unknown, fall back to the per-person line.
  const familyDealSize = salesPrice ? familySize(passengerCounts?.adults, passengerCounts?.children) : null;
  const displayPrice = familyDealSize && salesPrice ? salesPrice : pricePerPerson || salesPrice || null;

  return buildGeneratedPostText(
    {
      title,
      destination,
      nights: safeNights,
      boardBasis,
      departureAirport,
      transferType,
      travelDate: travelDate || null,
      quoteType,
      lodgeName,
      parkName,
      parkLocation,
      tourOperator,
      price: displayPrice,
      familySize: familyDealSize,
    },
    contact,
    usageOrgId,
  );
}

export const socialPostService = {
  async generatePost(params: GeneratePostParams, scope: ScopeOrTrusted): Promise<TravelDeal> {
    await assertQuoteInScope(params.quoteId, scope);
    // Only reachable by callers with no agency filter (trusted, platform admin): the id is a general post, not a quote.
    if (await socialPostRepository.isGeneralPostId(params.quoteId)) {
      throw new AppError("A general post has no quote to generate from", 400);
    }
    // Usage-metering context — null for platform_admin/trusted callers (no
    // org to attribute the spend to), in which case callOpenAI just skips
    // recording.
    const usageOrgId = effectiveOrgId(scope);

    if (await socialPostRepository.isTestTransactionForQuote(params.quoteId)) {
      throw new AppError("Cannot generate social post for a test transaction", 400);
    }

    // Branding always follows the quote's own org, even when the caller is a
    // platform admin acting outside their normal org scope — never falls back
    // to any hardcoded agency's contact details.
    const [dealOrgId, passengerCounts] = await Promise.all([
      socialPostRepository.findOrgIdForQuote(params.quoteId),
      socialPostRepository.findPassengerCountsForQuote(params.quoteId),
    ]);
    const orgBranding = dealOrgId ? await socialPostRepository.findOrganizationBrandingById(dealOrgId) : null;
    const contact = buildOrgSocialContact(orgBranding);

    const { quoteId } = params;
    const { text } = await buildQuotePostText(params, contact, passengerCounts, usageOrgId);
    const generated = { ...text, hashtags: [] };

    // Regenerating must not create a second deal for the quote: refresh the
    // generated fields on the existing row, leaving onlySocialsId/postSchedule alone.
    const existing = await socialPostRepository.findByQuoteId(quoteId);
    if (existing) {
      const refreshed = await socialPostRepository.update(existing.id, generated);
      if (!refreshed) throw new AppError("Travel deal not found", 404);
      return refreshed;
    }

    return await socialPostRepository.create({ quote_id: quoteId, ...generated });
  },

  /** A blank social post with no quote, stamped with the creator's agency, shop and id. Never AI-generated. */
  async createGeneralPost(scope: ScopeOrTrusted, input: CreateGeneralPostInput): Promise<TravelDeal> {
    const s = assertCanCreateGeneralPost(scope);
    return socialPostRepository.createGeneral({
      title: input.title?.trim() ?? "",
      post: input.post ? toOnlySocialsBody(input.post) : "",
      orgId: s.orgId,
      branchId: s.branchId ?? null,
      createdBy: s.userId ?? null,
    });
  },

  /**
   * The caller's live copy of a community post in their agency + shop slot, or null. Same roles as creating a general post
   * (403 otherwise). A copy whose quote was deleted does not count (it frees the slot). A legacy general-post copy has no quote.
   */
  async findCommunityCopy(communityPostId: string, scope: ScopeOrTrusted): Promise<TravelDeal | null> {
    const s = assertCanCreateGeneralPost(scope);
    return socialPostRepository.findCommunityCopyForSlot(communityPostId, s);
  },

  /** Quotes of the caller's own shop copies that never went live (inactive for over 10 minutes: a crash mid-add). */
  async findStaleCommunityCopyQuoteIds(communityPostId: string, scope: ScopeOrTrusted): Promise<string[]> {
    const s = assertCanCreateGeneralPost(scope);
    return socialPostRepository.findStaleCommunityCopyQuoteIds(communityPostId, s);
  },

  /** Frees the caller's slot of copies whose quote was deleted (the old post stops pointing at the community post). */
  async releaseDeletedCommunityCopies(communityPostId: string, scope: ScopeOrTrusted): Promise<void> {
    const s = assertCanCreateGeneralPost(scope);
    await socialPostRepository.releaseDeletedCommunityCopies(communityPostId, s);
  },

  /**
   * Makes the post of a community quote: the text is generated exactly as "Generate post" does for that quote (same
   * parameters from the shared builder, same text builder, the agency's own branding), then stored on a travel deal STAMPED
   * with the caller's agency, shop and id and the community post it came from (the once-per-shop slot). If the AI could not
   * write part of the text the fixed wording is used and generationFailed is set; if the text could not be built at all the
   * post is blank. Losing the once-per-shop race (unique violation) returns the winner's deal with lostRace set, and the
   * caller then discards its own quote.
   */
  async generateCommunityQuotePost(
    quoteId: string,
    scope: ScopeOrTrusted,
    community: CommunityPost,
    card: QuoteCardFieldsInput,
  ): Promise<CommunityQuotePostResult> {
    const s = assertCanCreateGeneralPost(scope);
    const params = buildGenerateParams(card);
    if ("error" in params) throw new AppError(params.error, 422);

    let generated: { title: string; post: string } & Partial<GeneratedPostText> = { title: params.title, post: "" };
    let generationFailed = false;
    try {
      const [branding, passengerCounts] = await Promise.all([
        socialPostRepository.findOrganizationBrandingById(s.orgId),
        socialPostRepository.findPassengerCountsForQuote(quoteId),
      ]);
      const { text, aiFallback } = await buildQuotePostText(params, buildOrgSocialContact(branding), passengerCounts, s.orgId);
      generated = text;
      generationFailed = aiFallback;
    } catch (err) {
      console.error("[SocialPost] community quote post generation failed:", err instanceof Error ? err.message : err);
      generationFailed = true;
    }

    try {
      const deal = await socialPostRepository.create({
        quote_id: quoteId,
        ...generated,
        hashtags: [],
        org_id: s.orgId,
        branch_id: s.branchId ?? null,
        created_by: s.userId ?? null,
        community_post_id: community.id,
        community_source_content_at: community.content_updated_at,
      });
      return { deal, lostRace: false, generationFailed };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const winner = await socialPostRepository.findCommunityCopyForSlot(community.id, s);
      if (!winner) throw err;
      return { deal: winner, lostRace: true, generationFailed: false };
    }
  },

  /** One general post as the list returns it; 404 when it does not exist or the caller may not see it. */
  async getGeneralPost(id: string, scope: ScopeOrTrusted): Promise<GeneralPostListItem> {
    const row = await socialPostRepository.findGeneralRowInScope(id, scope);
    if (!row) throw new AppError("Travel deal not found", 404);
    return { ...row, isGeneralPost: true, status: deriveGeneralStatus(row) };
  },

  async listGeneralPosts(filters: GeneralPostFilters, scope: ScopeOrTrusted): Promise<GeneralPostPage> {
    const { rows, total } = await socialPostRepository.findGeneralPaginated(filters, scope);
    const now = new Date();
    const items: GeneralPostListItem[] = rows.map((row) => ({ ...row, isGeneralPost: true, status: deriveGeneralStatus(row, now) }));
    return { items, page: filters.page, limit: filters.limit, total, hasMore: (filters.page + 1) * filters.limit < total };
  },

  async getGeneralPostStatusCounts(
    filters: Pick<GeneralPostFilters, "search" | "from" | "to">,
    scope: ScopeOrTrusted,
  ): Promise<GeneralPostStatusCounts> {
    return socialPostRepository.countGeneralByStatus(filters, scope);
  },

  /** The quote's post; a community copy also carries `communitySourceWarning` (changed / withdrawn source). */
  async getTravelDealByQuoteId(quoteId: string, scope: ScopeOrTrusted): Promise<(TravelDeal & { communitySourceWarning?: CommunitySourceWarning | null }) | null> {
    await assertQuoteInScope(quoteId, scope);
    const deal = await socialPostRepository.findByQuoteId(quoteId);
    return deal ?? null;
  },

  async updateTravelDeal(id: string, data: UpdateSocialPostInput, scope: ScopeOrTrusted): Promise<TravelDeal> {
    const deal = await assertDealInScope(id, scope);
    // Explicit allow-list: never forward request keys (onlySocialsId, quote_id, postSchedule...) to the repository.
    const payload: Partial<Pick<TravelDeal, "title" | "post" | "only_socials_targets" | "post_images">> = {};
    if (typeof data.post === "string") payload.post = toOnlySocialsBody(data.post);
    // The internal card name exists only on general posts; a quote-backed post's title is generated, not edited.
    if (data.title !== undefined) {
      if (deal.quote_id) throw new AppError("Only a general post has an internal name", 400);
      payload.title = data.title.trim();
    }
    // The photo list is local only: it never touches OnlySocials media (a scheduled post's media changes at reschedule).
    if (data.postImages !== undefined) await assertStoredImagesBelongToDealOrg(deal, data.postImages.map((i) => i.url));
    if (data.postImages !== undefined) payload.post_images = data.postImages.map((i) => ({ url: i.url, selected: i.selected }));
    // Swapping the post's cover (first ticked photo) also swaps the quote's cover. Done before the post is saved,
    // so a REFUSED write (403/404) leaves nothing saved; a failure after it (OnlySocials push, accounts) keeps the
    // swap, which is harmless and repeatable. It only counts as a swap when the editor says which cover it loaded
    // with and the new one differs: a save that did not touch the cover (or an older client that sends no baseline)
    // never moves the quote's cover, even if the quote's own photos or cover changed meanwhile.
    if (payload.post_images && deal.quote_id && data.postImagesBaselineCover !== undefined) {
      const newCover = firstSelectedUrl(payload.post_images);
      if (newCover && newCover !== data.postImagesBaselineCover) {
        await quoteImageService.setCoverByUrl(deal.quote_id, newCover, scope);
      }
    }
    // A post still waiting to go out is changed on OnlySocials FIRST (same date/time, accounts and media); the
    // local text is only saved once that succeeded, so the two never disagree. Posted/draft deals stay local-only.
    const pushedToOnlySocials =
      payload.post !== undefined && isStillScheduled(deal)
        ? await pushTextToScheduledPost(deal, payload.post, await dealOrgId(id, scope), data.postScheduleLocal)
        : null;
    if (pushedToOnlySocials) {
      payload.only_socials_targets = toStoredTargets(pushedToOnlySocials.targets);
    }
    // The text is always saved. The accounts part is checked against the agency allow-list only (no live OnlySocials
    // call, no connection check: that strict check belongs to schedule/reschedule), so an outage or one disconnected
    // account can never lose a text edit. If the accounts are refused, the text is saved first, then the error is raised.
    let accountError: AppError | null = null;
    if (data.accountIds !== undefined) {
      try {
        // A scheduled post's accounts live on OnlySocials; only a reschedule can change them.
        if (deal.onlySocialsId) throw new AppError("Reschedule the post to change the accounts it posts to", 400);
        payload.only_socials_targets = toStoredTargets(
          await socialSettingsService.resolveDraftTargets(await dealOrgId(id, scope), data.accountIds),
        );
      } catch (err) {
        if (!(err instanceof AppError)) throw err;
        accountError = err;
      }
    }
    const updated = Object.keys(payload).length === 0 ? deal : await socialPostRepository.update(id, payload);
    if (!updated) throw new AppError("Travel deal not found", 404);
    if (accountError) {
      const savedText = payload.post !== undefined;
      throw new AppError(
        `${savedText ? "Your text was saved, but the accounts were not: " : "The accounts were not saved: "}${accountError.message}`,
        accountError.statusCode,
      );
    }
    // Only posted deals live in the vector store; keep the row fresh on edits.
    if (updated.onlySocialsId) syncDealEmbedding(updated);
    return updated;
  },

  async schedulePost(
    id: string,
    postSchedule: string,
    postScheduleLocal: string,
    existingImageIds: number[],
    newFiles: Express.Multer.File[],
    imageUrls: string[] = [],
    scope: ScopeOrTrusted = { orgId: null },
    imageOrder?: string[],
    accountIds?: number[],
  ): Promise<SchedulePostResult> {
    const t0 = Date.now();
    console.log(`[SocialPost][timing] schedulePost START id=${id}`);
    const deal = await assertDealInScope(id, scope);
    console.log(`[SocialPost][timing] assertDealInScope: ${Date.now() - t0}ms`);
    if (imageOrder) assertOrderTokens(imageOrder, { existingIds: existingImageIds, fileCount: newFiles.length, urlCount: imageUrls.length });
    const orgId = await dealOrgId(id, scope);
    const targets = await resolveTargets(accountIds, deal, orgId);
    const sentBody = toOnlySocialsBody(deal.post);
    // Cheap Instagram checks BEFORE any paid upscale or upload; the post-check below still catches dropped uploads.
    assertInstagramRules(targets, existingImageIds.length + newFiles.length + imageUrls.length, sentBody);
    assertGeneralPostHasContent(deal, sentBody, existingImageIds.length + newFiles.length + imageUrls.length);
    await assertStoredImagesBelongToDealOrg(deal, imageUrls);

    // Never blocks or fails the schedule: unusable images fall back to the original.
    const tUpscale = Date.now();
    const prepared = await autoUpscaleService.prepareImagesForPost({
      quoteId: deal.quote_id,
      imageUrls,
      files: newFiles,
      scope,
    });
    console.log(`[SocialPost][timing] auto-upscale phase: ${Date.now() - tUpscale}ms`);

    const tMedia = Date.now();
    const { ids: allImageIds, failedUrls } = await resolveMediaIds(
      buildMediaSlots({ existingImageIds, inputFiles: newFiles, inputUrls: imageUrls, prepared, order: imageOrder }),
    );
    console.log(`[SocialPost][timing] media phase total: ${Date.now() - tMedia}ms (${allImageIds.length} ids, ${failedUrls.length} failed)`);

    // OnlySocials stores the date/time verbatim (no timezone), so give it the
    // user's local wall-clock value; the DB keeps the absolute UTC instant.
    const tSchedule = Date.now();
    assertInstagramRules(targets, allImageIds.length, sentBody);
    const result = await scheduleOnlySocialsPost(postScheduleLocal, sentBody, allImageIds, targets);
    console.log(`[SocialPost][timing] scheduleOnlySocialsPost: ${Date.now() - tSchedule}ms`);

    const tDb = Date.now();
    const updated = await socialPostRepository.update(id, {
      onlySocialsId: result.uuid,
      only_socials_targets: toStoredTargets(targets),
      postSchedule: new Date(postSchedule),
    });
    if (!updated) throw await discardOrphanedOnlySocialsPost(result.uuid);
    console.log(`[SocialPost][timing] db update: ${Date.now() - tDb}ms`);
    void recordSocialUsage(id, orgId, targets, scope);
    console.log(`[SocialPost][timing] schedulePost DONE id=${id} total=${Date.now() - t0}ms`);
    syncDealEmbedding(updated);
    return {
      deal: updated,
      failedImageUrls: failedUrls,
      autoUpscale: { upscaled: prepared.upscaled, skipped: prepared.skipped },
    };
  },

  async reschedulePost(
    id: string,
    newPostSchedule: string,
    newPostScheduleLocal: string,
    existingImageIds: number[],
    newFiles: Express.Multer.File[],
    postContent: string,
    imageUrls: string[] = [],
    scope: ScopeOrTrusted = { orgId: null },
    imageOrder?: string[],
    accountIds?: number[],
  ): Promise<SchedulePostResult> {
    const t0 = Date.now();
    console.log(`[SocialPost][timing] reschedulePost START id=${id}`);
    const deal = await assertDealInScope(id, scope);
    if (!deal.onlySocialsId) throw new AppError("Post has not been scheduled on OnlySocials yet", 400);
    console.log(`[SocialPost][timing] assertDealInScope: ${Date.now() - t0}ms`);
    if (imageOrder) assertOrderTokens(imageOrder, { existingIds: existingImageIds, fileCount: newFiles.length, urlCount: imageUrls.length });
    // Missing accountIds falls back to the stored targets, then the legacy account.
    const orgId = await dealOrgId(id, scope);
    const targets = await resolveTargets(accountIds, deal, orgId);
    const sentBody = toOnlySocialsBody(postContent);
    assertInstagramRules(targets, existingImageIds.length + newFiles.length + imageUrls.length, sentBody);
    assertGeneralPostHasContent(deal, sentBody, existingImageIds.length + newFiles.length + imageUrls.length);
    await assertStoredImagesBelongToDealOrg(deal, imageUrls);

    // Never blocks or fails the schedule: unusable images fall back to the original.
    const tUpscale = Date.now();
    const prepared = await autoUpscaleService.prepareImagesForPost({
      quoteId: deal.quote_id,
      imageUrls,
      files: newFiles,
      scope,
    });
    console.log(`[SocialPost][timing] auto-upscale phase: ${Date.now() - tUpscale}ms`);

    const tMedia = Date.now();
    const { ids: allImageIds, failedUrls } = await resolveMediaIds(
      buildMediaSlots({ existingImageIds, inputFiles: newFiles, inputUrls: imageUrls, prepared, order: imageOrder }),
    );
    console.log(`[SocialPost][timing] media phase total: ${Date.now() - tMedia}ms (${allImageIds.length} ids, ${failedUrls.length} failed)`);

    // OnlySocials gets the local wall-clock value; the DB keeps the UTC instant.
    const tSchedule = Date.now();
    assertInstagramRules(targets, allImageIds.length, sentBody);
    await rescheduleOnlySocialsPost(
      deal.onlySocialsId,
      newPostScheduleLocal,
      sentBody,
      allImageIds,
      targets
    );
    console.log(`[SocialPost][timing] rescheduleOnlySocialsPost: ${Date.now() - tSchedule}ms`);

    const tDb = Date.now();
    // The PUT answers only { success }, so the post keeps its existing onlySocialsId. The text was just sent to
    // OnlySocials, so it is saved with the schedule (an empty postContent leaves the stored text alone).
    const updated = await socialPostRepository.update(id, {
      ...(postContent ? { post: sentBody } : {}),
      only_socials_targets: toStoredTargets(targets),
      postSchedule: new Date(newPostSchedule),
    });
    if (!updated) throw await discardOrphanedOnlySocialsPost(deal.onlySocialsId);
    console.log(`[SocialPost][timing] db update: ${Date.now() - tDb}ms`);
    if (isStillScheduled(deal)) {
      const kept = new Set(targets.map((t) => t.accountId));
      void removeSocialUsage(id, orgId, storedTargets(deal).map((t) => t.accountId).filter((a) => !kept.has(a)));
    }
    void recordSocialUsage(id, orgId, targets, scope);
    console.log(`[SocialPost][timing] reschedulePost DONE id=${id} total=${Date.now() - t0}ms`);
    syncDealEmbedding(updated);
    return {
      deal: updated,
      failedImageUrls: failedUrls,
      autoUpscale: { upscaled: prepared.upscaled, skipped: prepared.skipped },
    };
  },

  async deleteScheduledPost(id: string, scope: ScopeOrTrusted): Promise<TravelDeal> {
    const deal = await assertDealInScope(id, scope);
    if (!deal.onlySocialsId) throw new AppError("Post has not been scheduled on OnlySocials", 400);

    await deleteOnlySocialsPost(deal.onlySocialsId);

    const updated = await socialPostRepository.update(id, {
      onlySocialsId: null,
      postSchedule: null,
    });
    if (!updated) throw new AppError("Travel deal not found", 404);
    // A post deleted before its posting time never went out, so it stops counting.
    if (isStillScheduled(deal)) {
      void removeSocialUsage(id, effectiveOrgId(scope), storedTargets(deal).map((t) => t.accountId));
    }
    removeDealEmbedding(id);
    return updated;
  },

  /** Deletes a general post that is not on OnlySocials. A quote-backed post is never deleted here. */
  async deleteGeneralPost(id: string, scope: ScopeOrTrusted): Promise<void> {
    const deal = await assertDealInScope(id, scope);
    if (deal.quote_id) throw new AppError("Only a general post can be deleted", 400);
    if (deal.onlySocialsId) throw new AppError("This post is scheduled or posted. Unschedule it before deleting it", 400);
    // Decided in SQL (still an unscheduled draft): a schedule that finished meanwhile must not be deleted underneath.
    const removed = await socialPostRepository.deleteGeneral(id);
    if (removed === 0) {
      throw new AppError("This post is being scheduled or has just been scheduled, so it was not deleted. Refresh and try again", 409);
    }
    removeDealEmbedding(id);
  },

  async uploadMedia(files: Express.Multer.File[]): Promise<OnlySocialsMediaUploadResponse[]> {
    if (!files || files.length === 0) throw new AppError("No files provided", 400);
    return await uploadMultipleOnlySocialsMedia(files);
  },

  async getQuoteImages(quoteId: string, scope: ScopeOrTrusted): Promise<{ url: string; name: string; source: string; isPrimary: boolean }[]> {
    await assertQuoteInScope(quoteId, scope);
    let images: Array<{ url: string; name: string; source: string; isPrimary: boolean }> = [];
    try {
      images = await socialPostRepository.findAllImagesForQuote(quoteId);
    } catch (err) {
      console.error("[SocialPost] Error fetching quote images:", err);
    }
    return images.sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0));
  },

  async getPostMedia(id: string, scope: ScopeOrTrusted): Promise<{ media: OnlySocialsMediaContent[]; postContent: string }> {
    const deal = await assertDealInScope(id, scope);
    if (!deal.onlySocialsId) return { media: [], postContent: "" };
    const post = await fetchOnlySocialsPost(deal.onlySocialsId);
    const version = post.versions?.find((v) => v.is_original) ?? post.versions?.[0];
    const firstContent = version?.content?.[0];
    return {
      media: firstContent?.media ?? [],
      postContent: firstContent?.body ?? "",
    };
  },
};
