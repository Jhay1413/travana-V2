import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler";
import { communityPostIngestService } from "./community-post-ingest.service";
import { parseCommunityPostBody } from "./community-post-ingest.validator";

// Machine-to-machine API: plain JSON (no staff envelope). Errors still go through the global error middleware.
export const communityPostIngestController = {
  upsert: asyncHandler(async (req: Request, res: Response) => {
    const { externalId } = req.params as { externalId: string };
    const result = await communityPostIngestService.upsert(externalId, parseCommunityPostBody(req.body), req.body);
    res.status(result.outcome === "created" ? 201 : 200).json({ id: result.id, externalId: result.externalId, status: result.status });
  }),

  withdraw: asyncHandler(async (req: Request, res: Response) => {
    const { externalId } = req.params as { externalId: string };
    await communityPostIngestService.withdraw(externalId);
    res.status(204).end();
  }),

  batch: asyncHandler(async (req: Request, res: Response) => {
    const { items } = req.body as { items: unknown[] };
    res.status(200).json({ results: await communityPostIngestService.upsertBatch(items) });
  }),
};
