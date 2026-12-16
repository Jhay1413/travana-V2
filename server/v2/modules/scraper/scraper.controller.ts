import { Request, Response } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { successResponse } from '../../utils/response';
import { getScope } from '../../utils/scope';
import { scraperService } from './scraper.service';
import { buildImportPageResponse } from './scraper-import-response';

export const scraperController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const data = await scraperService.list(getScope(req));
    return successResponse(res, data, 'Supplier scrapers retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const data = await scraperService.getById(String(req.params.id), getScope(req));
    return successResponse(res, data, 'Supplier scraper retrieved');
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const data = await scraperService.create(req.body, scope, scope.userId ?? undefined);
    return successResponse(res, data, 'Supplier scraper created', 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const data = await scraperService.update(String(req.params.id), req.body, getScope(req));
    return successResponse(res, data, 'Supplier scraper updated');
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    await scraperService.remove(String(req.params.id), getScope(req));
    return res.status(204).send();
  }),

  // Used by the quote form's "Import" button: resolve the supplier from the URL
  // for this org, then scrape. Returns the ScraperJson the import pipeline eats.
  //
  // The response body stays backward-compatible: the client reads the quote's
  // fields directly off `data` (see client/src/features/quote/api/use-easyjet-import.ts),
  // so the quote is spread at the top level rather than nested — `validation` is
  // added alongside it as a new, additive field existing callers simply ignore.
  scrape: asyncHandler(async (req: Request, res: Response) => {
    const { url, supplierKey, adults, children, infants } = req.body;
    const { quote, validation } = await scraperService.scrapeFromUrl(
      url,
      getScope(req),
      { adults, children, infants },
      supplierKey,
    );
    return successResponse(res, { ...quote, validation }, 'Scraped supplier deal');
  }),

  // Marks an AI-generated extraction spec reviewed (or sends it back for
  // review). Does not gate importing — see scraperService.approveSpec.
  approveSpec: asyncHandler(async (req: Request, res: Response) => {
    const approve = req.body?.approve !== false;
    const data = await scraperService.approveSpec(String(req.params.id), getScope(req), approve);
    return successResponse(res, data, approve ? 'Extraction spec approved' : 'Extraction spec flagged for review');
  }),

  // Manual capture path: the user's own (already logged-in) browser posts the
  // rendered deal page. The supplier is worked out from the captured URL, and an
  // unrecognised site gets a supplier created for it, so the response says what
  // happened — a new supplier and its fresh spec both want reviewing.
  importPage: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const result = await scraperService.importFromPage(req.body, scope, scope.userId ?? undefined);
    const { data, message } = buildImportPageResponse(result);
    return successResponse(res, data, message);
  }),

  // Field-picker submission: merges a click-verified field mapping into the
  // supplier's stored extraction spec. Open to any authenticated agent (see
  // scraper.routes.ts / scraperService.savePicks for why) — the response
  // shape is fixed for the picker UI: { supplierKey, applied, problems,
  // preserved, specNeedsReview }.
  savePicks: asyncHandler(async (req: Request, res: Response) => {
    const scope = getScope(req);
    const result = await scraperService.savePicks(req.body, scope, scope.userId ?? undefined);
    return successResponse(res, result, 'Field picks saved to the extraction spec');
  }),
};
