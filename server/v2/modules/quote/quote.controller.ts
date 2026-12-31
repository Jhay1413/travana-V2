import { Request, Response } from "express";
import { newQuoteService } from "./quote.service";
import { successResponse } from "../../utils/response";
import { asyncHandler } from "../../utils/async-handler";
import { getUserId } from "../../utils/get-user-id";
import { getScope } from "../../utils/scope";
import { uploadImageToS3 } from "../../utils/image-storage";
import { ENGAGEMENT_PERIODS, SOCIAL_STATUSES, type FreeQuoteBoardQuery, type PortalStatus, type SocialStatus } from "./quote.types";
import { parseFreeQuoteBoardFilters } from "./quote.validator";

const QUOTE_STATUS_MAP: Record<string, string> = {
  // New-enum identity pass-through
  "quoted": "quoted",
  "in_play": "in_play",
  "lost": "lost",
  "archived": "archived",
  // Legacy label → new-enum mapping
  "In Play": "quoted",
  "in play": "quoted",
  "New Lead": "quoted",
  "NEW_LEAD": "quoted",
  "Quote In Progress": "quoted",
  "QUOTE_IN_PROGRESS": "quoted",
  "Quote Call": "quoted",
  "QUOTE_CALL": "quoted",
  "Quote Ready": "quoted",
  "QUOTE_READY": "quoted",
  "Requote": "quoted",
  "REQUOTE": "quoted",
  "draft": "quoted",
  "Awaiting Decision": "in_play",
  "AWAITING_DECISION": "in_play",
  "Won": "quoted",
  "WON": "quoted",
  "accepted": "quoted",
  "Archived": "archived",
  "ARCHIVED": "archived",
  "Inactive": "archived",
  "INACTIVE": "archived",
  "Expired": "archived",
  "EXPIRED": "archived",
  "Lost": "lost",
  "LOST": "lost",
};

function normalizeQuoteStatus(data: any) {
  if (data.quote_status) {
    data.quote_status = QUOTE_STATUS_MAP[data.quote_status] ?? data.quote_status;
  }
  return data;
}

// Accepts "A,B" or repeated ?tags=A&tags=B (validated upstream as string | string[]).
function parseTagsParam(value: unknown): string[] {
  const raw = Array.isArray(value) ? value.join(",") : typeof value === "string" ? value : "";
  return raw.split(",").map((t) => t.trim()).filter(Boolean);
}

/** The filters of GET /quotes/free (paging aside), shared with its board facets. */
function parseFreeQuoteQuery(query: Request["query"]): FreeQuoteBoardQuery {
  const portalStatusParam = query.portalStatus as string;
  const portalStatus: PortalStatus =
    portalStatusParam === "active" || portalStatusParam === "expired" ? portalStatusParam : "all";
  const socialStatusParam = query.socialStatus as string | undefined;
  return {
    scheduledOnly: (query.scheduledOnly as string) === "true",
    scheduleFilter: (query.scheduleFilter as string) || "none",
    rangeStart: (query.rangeStart as string) || "",
    rangeEnd: (query.rangeEnd as string) || "",
    search: (query.search as string) || "",
    unscheduledOnly: (query.unscheduledOnly as string) === "true",
    showOnPortal: (query.showOnPortal as string) === "true",
    portalStatus,
    // Comma-separated tag names, e.g. ?tags=Summer,Beach. Empty/absent ⇒ no tag filtering.
    tags: parseTagsParam(query.tags),
    socialStatus: SOCIAL_STATUSES.find((st): st is SocialStatus => st === socialStatusParam),
    board: parseFreeQuoteBoardFilters(query),
  };
}

export const quoteController = {
  listQuotes: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const { status, transactionId } = req.query;
    let quotes;

    if (transactionId && typeof transactionId === "string") {
      quotes = await newQuoteService.listQuotesByTransaction(transactionId, scope);
    } else if (status && typeof status === "string") {
      quotes = await newQuoteService.listQuotesByStatus(
        status as Parameters<typeof newQuoteService.listQuotesByStatus>[0],
        scope,
      );
    } else {
      quotes = await newQuoteService.listQuotes(scope);
    }

    return successResponse(res, quotes, "Quotes retrieved successfully");
  }),

  listFreeQuotes: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const page = parseInt(req.query.page as string) || 0;
    const pageSize = parseInt(req.query.pageSize as string) || 12;
    const q = parseFreeQuoteQuery(req.query);

    const quotes = await newQuoteService.listFreeQuotesPaginated(page, pageSize, q.scheduledOnly, q.scheduleFilter, q.search, q.rangeStart, q.rangeEnd, scope, q.unscheduledOnly, q.showOnPortal, q.portalStatus, q.tags, q.socialStatus, q.board);

    return successResponse(res, { quotes, page, pageSize, hasMore: quotes.length === pageSize }, "Free quotes retrieved successfully");
  }),

  // GET /quotes/free/board-facets - the Social posts board's status, holiday type and destination counts.
  getFreeQuoteBoardFacets: asyncHandler(async (req: Request, res: Response) => {
    const facets = await newQuoteService.getFreeQuoteBoardFacets(parseFreeQuoteQuery(req.query), getScope(req));
    return successResponse(res, facets, "Free quote board facets retrieved successfully");
  }),

  // GET /quotes/free/status-counts - derived social-status counts, honouring search + tags.
  getFreeQuoteStatusCounts: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const search = (req.query.search as string) || "";
    const tags = parseTagsParam(req.query.tags);
    const counts = await newQuoteService.getFreeQuoteStatusCounts(search, tags, scope);
    return successResponse(res, counts, "Free quote status counts retrieved successfully");
  }),

  // GET /quotes/free/:id - one free quote as the board's card row (404 when out of scope or not a live free quote).
  getFreeQuoteCard: asyncHandler(async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const card = await newQuoteService.getFreeQuoteCard(id, getScope(req));
    return successResponse(res, card, "Free quote retrieved successfully");
  }),

  getQuoteById: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const quote = await newQuoteService.getQuoteWithDetails(id, scope);
    return successResponse(res, quote, "Quote retrieved successfully");
  }),

  createQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const body = req.body.data ? JSON.parse(req.body.data) : req.body;
    const files = (req.files as Express.Multer.File[]) || [];

    if (!body.transaction_id) {
      return res.status(400).json({ success: false, message: "transaction_id is required when creating a quote" });
    }

    if (files.length > 0) {
      const urls = await Promise.all(files.map((f) => uploadImageToS3(f, "quote-images")));
      body.images = [...(body.images || []), ...urls];
    }
    normalizeQuoteStatus(body);
    // Set by "Copy to client" from a social quote: the source's operators stay allowed.
    const sourceQuoteId = typeof body.source_quote_id === "string" && body.source_quote_id ? body.source_quote_id : undefined;
    delete body.source_quote_id;
    const quote = sourceQuoteId
      ? await newQuoteService.createQuote(body, scope, { sourceQuoteId })
      : await newQuoteService.createQuote(body, scope);
    return successResponse(res, quote, "Quote created successfully", 201);
  }),

  createSocialQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const body = req.body.data ? JSON.parse(req.body.data) : req.body;
    const files = (req.files as Express.Multer.File[]) || [];

    const userId = getUserId(req as any);
    if (!userId) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    if (files.length > 0) {
      const urls = await Promise.all(files.map((f) => uploadImageToS3(f, "quote-images")));
      body.images = [...(body.images || []), ...urls];
    }

    normalizeQuoteStatus(body);
    const quote = await newQuoteService.createSocialQuote(userId, body, scope);
    return successResponse(res, quote, "Social quote created successfully", 201);
  }),

  duplicateQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const quote = await newQuoteService.duplicateQuote(id, req.body ?? {}, scope);
    return successResponse(res, quote, "Quote duplicated successfully", 201);
  }),

  updateQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const body = req.body.data ? JSON.parse(req.body.data) : req.body;
    const files = (req.files as Express.Multer.File[]) || [];

    if (files.length > 0) {
      const urls = await Promise.all(files.map((f) => uploadImageToS3(f, "quote-images")));
      body.images = [...(body.images || []), ...urls];
    }

    normalizeQuoteStatus(body);
    const quote = await newQuoteService.updateQuote(id, body, scope);
    return successResponse(res, quote, "Quote updated successfully");
  }),

  deleteQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const newPrimaryQuoteId = typeof req.body?.newPrimaryQuoteId === "string" ? req.body.newPrimaryQuoteId : undefined;
    await newQuoteService.deleteQuote(id, scope, newPrimaryQuoteId);
    res.status(204).send();
  }),

  addFlight: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const flight = await newQuoteService.addFlight(quoteId, req.body, scope);
    return successResponse(res, flight, "Flight added successfully", 201);
  }),

  updateFlight: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const flightId = req.params.flightId as string;
    const flight = await newQuoteService.updateFlight(quoteId, flightId, req.body, scope);
    return successResponse(res, flight, "Flight updated successfully");
  }),

  removeFlight: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const flightId = req.params.flightId as string;
    await newQuoteService.removeFlight(quoteId, flightId, scope);
    res.status(204).send();
  }),

  addAccommodation: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const accommodation = await newQuoteService.addAccommodation(quoteId, req.body, scope);
    return successResponse(res, accommodation, "Accommodation added successfully", 201);
  }),

  updateAccommodation: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const accommodationId = req.params.accommodationId as string;
    const accommodation = await newQuoteService.updateAccommodation(quoteId, accommodationId, req.body, scope);
    return successResponse(res, accommodation, "Accommodation updated successfully");
  }),

  removeAccommodation: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const accommodationId = req.params.accommodationId as string;
    await newQuoteService.removeAccommodation(quoteId, accommodationId, scope);
    res.status(204).send();
  }),

  addTransfer: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const transfer = await newQuoteService.addTransfer(quoteId, req.body, scope);
    return successResponse(res, transfer, "Transfer added successfully", 201);
  }),

  removeTransfer: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const transferId = req.params.transferId as string;
    await newQuoteService.removeTransfer(quoteId, transferId, scope);
    res.status(204).send();
  }),

  addPassenger: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const passenger = await newQuoteService.addPassenger(quoteId, req.body, scope);
    return successResponse(res, passenger, "Passenger added successfully", 201);
  }),

  removePassenger: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const passengerId = req.params.passengerId as string;
    await newQuoteService.removePassenger(quoteId, passengerId, scope);
    res.status(204).send();
  }),

  updateQuoteTags: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const { tags } = req.body;

    if (!Array.isArray(tags)) {
      return res.status(400).json({ success: false, message: "Tags must be an array" });
    }

    await newQuoteService.updateQuoteTags(quoteId, tags, scope);
    const updatedQuote = await newQuoteService.getQuoteWithDetails(quoteId, scope);
    return successResponse(res, updatedQuote, "Tags updated successfully");
  }),

  // DELETE /quotes/:id/tags/:tagId - detach one tag from this quote only (never deletes the tag).
  detachQuoteTag: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    await newQuoteService.detachQuoteTag(req.params.id as string, req.params.tagId as string, scope);
    res.status(204).send();
  }),

  getQuoteTags: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const quoteId = req.params.id as string;
    const tags = await newQuoteService.getQuoteTags(quoteId, scope);
    return successResponse(res, tags, "Tags retrieved successfully");
  }),

  setPortalVisibility: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const showOnPortal = !!req.body?.show_on_portal;
    await newQuoteService.setPortalVisibility(id, showOnPortal, scope);
    res.json({ success: true, show_on_portal: showOnPortal });
  }),

  setFeatured: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const isFeatured = !!req.body?.is_featured;
    await newQuoteService.setFeatured(id, isFeatured, scope);
    res.json({ success: true, is_featured: isFeatured });
  }),

  portalPush: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const sent = await newQuoteService.sendPortalPush(id, scope);
    res.json({ success: true, sent });
  }),

  listRecentClientEngagement: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const limitRaw = Number.parseInt((req.query.limit as string) ?? "10", 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 10;
    // mine/period are validated by recentEngagementQueryValidator upstream.
    const mine = req.query.mine === "true";
    const periodRaw = req.query.period;
    const period = ENGAGEMENT_PERIODS.find((p) => p === periodRaw);
    const rows = await newQuoteService.getRecentClientEngagement(scope, limit, { mine, period });
    return successResponse(res, rows, "Recent client engagement");
  }),

  setPrimaryQuote: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const id = req.params.id as string;
    const quote = await newQuoteService.setPrimaryQuote(id, scope);
    return successResponse(res, quote, "Primary quote updated successfully");
  }),

  // PATCH /quotes/:id/accepted — body validated by setAcceptedValidator.
  setAccepted: asyncHandler(async (req: Request, res: Response) => {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ success: false, error: "Unauthorized" });
    const scope = getScope(req);
    const id = req.params.id as string;
    const accepted = req.body.accepted as boolean;
    const quote = await newQuoteService.setAccepted(id, accepted, userId, scope);
    return successResponse(res, quote, accepted ? "Quote marked as accepted" : "Quote acceptance cleared");
  }),
};
