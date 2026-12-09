import type { Request, Response } from "express";
import * as targetsService from "./targets.service";
import { getScope } from "../../utils/scope";
import { AppError } from "../../utils/error-handler";
import { getRequestActor } from "../../utils/request-actor";
import { asyncHandler } from "../../utils/async-handler";
import { successResponse } from "../../utils/response";
import type { ShopTargetInput, AgentTargetInput, MonthsInput, OverrideInput, AllocationInput, GridRowInput, ClearHandSetInput } from "./targets.types";

function branchOverrideFrom(req: Request): string | undefined {
  const fromQuery = (req.query.branchId as string);
  if (typeof fromQuery === "string" && fromQuery.length > 0) return fromQuery;
  const body = req.body as { branchId?: unknown } | undefined;
  const fromBody = body && typeof body === "object" ? body.branchId : undefined;
  if (typeof fromBody === "string" && fromBody.length > 0) return fromBody;
  return undefined;
}

function handleError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      error: error.message,
      message: error.message,
    });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({
    error: fallbackMessage,
    message: error instanceof Error ? error.message : "Unknown error",
  });
}

export async function getTargetsOverview(req: Request, res: Response) {
  try {
    const overview = await targetsService.getTargetsOverview(getScope(req), branchOverrideFrom(req));
    res.json(overview);
  } catch (error) {
    return handleError(res, error, "Failed to fetch targets overview");
  }
}

export async function getShopTargets(req: Request, res: Response) {
  try {
    const targets = await targetsService.getAllShopTargets(getScope(req), branchOverrideFrom(req));
    res.json(targets);
  } catch (error) {
    return handleError(res, error, "Failed to fetch shop targets");
  }
}

export async function upsertShopTargets(req: Request, res: Response) {
  try {
    const { targets } = req.body as { targets: ShopTargetInput[]; branchId?: string };

    if (!targets || !Array.isArray(targets)) {
      return res.status(400).json({ error: "Invalid request body. Expected { targets: ShopTargetInput[] }" });
    }
    if (targets.length === 0) {
      return res.status(400).json({ error: "Targets array cannot be empty" });
    }

    const result = await targetsService.upsertShopTargets(getScope(req), targets, branchOverrideFrom(req), getRequestActor(req));
    res.json(result);
  } catch (error) {
    return handleError(res, error, "Failed to upsert shop targets");
  }
}

export async function getAgentTargets(req: Request, res: Response) {
  try {
    const targets = await targetsService.getAllAgentTargets(getScope(req), branchOverrideFrom(req));
    res.json(targets);
  } catch (error) {
    return handleError(res, error, "Failed to fetch agent targets");
  }
}

export async function getAgentTargetsByUserId(req: Request, res: Response) {
  try {
    let { userId } = req.params as Record<string, string>;
    if (Array.isArray(userId)) userId = userId[0];
    if (!userId) {
      return res.status(400).json({ error: "User ID is required" });
    }

    const targets = await targetsService.getAgentTargetsByUserId(getScope(req), userId, branchOverrideFrom(req));
    res.json(targets);
  } catch (error) {
    return handleError(res, error, "Failed to fetch agent targets");
  }
}

export async function upsertAgentTargets(req: Request, res: Response) {
  try {
    const { targets } = req.body as { targets: AgentTargetInput[]; branchId?: string };

    if (!targets || !Array.isArray(targets)) {
      return res.status(400).json({ error: "Invalid request body. Expected { targets: AgentTargetInput[] }" });
    }
    if (targets.length === 0) {
      return res.status(400).json({ error: "Targets array cannot be empty" });
    }

    const result = await targetsService.upsertAgentTargets(getScope(req), targets, branchOverrideFrom(req), getRequestActor(req));
    res.json(result);
  } catch (error) {
    return handleError(res, error, "Failed to upsert agent targets");
  }
}

export async function getAgents(req: Request, res: Response) {
  try {
    const agents = await targetsService.getAllAgents(getScope(req), branchOverrideFrom(req));
    res.json(agents);
  } catch (error) {
    return handleError(res, error, "Failed to fetch agents");
  }
}

// ─── Year view and redesign writes (successResponse envelope; errors via the global handler) ───

function userIdParam(req: Request): string {
  const { userId } = req.params as Record<string, string | string[]>;
  return Array.isArray(userId) ? userId[0] : userId;
}

export const getYear = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.getTargetsYear(getScope(req), Number(req.query.year));
  successResponse(res, data);
});

export const setBusiness = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.setBusinessTargets(getScope(req), getRequestActor(req), req.body as MonthsInput);
  successResponse(res, data, "Business target saved");
});

export const setMine = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.setMyTargets(getScope(req), getRequestActor(req), req.body as MonthsInput);
  successResponse(res, data, "Target saved");
});

export const setHomeworkerOverride = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.setHomeworkerOverride(
    getScope(req),
    getRequestActor(req),
    userIdParam(req),
    req.body as OverrideInput,
  );
  successResponse(res, data, "Homeworker target overridden");
});

export const revertHomeworkerOverride = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.revertHomeworkerOverride(
    getScope(req),
    getRequestActor(req),
    userIdParam(req),
    Number(req.query.year),
  );
  successResponse(res, data, "Override removed");
});

export const saveAllocation = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.saveAllocation(getScope(req), getRequestActor(req), req.body as AllocationInput);
  successResponse(res, data, "Targets saved");
});

export const getGrid = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.getTargetsGrid(getScope(req), Number(req.query.year));
  successResponse(res, data);
});

export const saveGridRow = asyncHandler(async (req: Request, res: Response) => {
  const data = await targetsService.saveGridRow(getScope(req), getRequestActor(req), req.body as GridRowInput);
  successResponse(res, data, "Targets saved");
});

export const clearHandSet = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as unknown as ClearHandSetInput;
  const data = await targetsService.clearHandSet(getScope(req), getRequestActor(req), userIdParam(req), { year: Number(q.year), branchId: String(q.branchId) });
  successResponse(res, data, "Back to automatic");
});

const DEFAULT_HISTORY_LIMIT = 6;

export const getHistory = asyncHandler(async (req: Request, res: Response) => {
  const raw = req.query.limit;
  const limit = raw === undefined ? DEFAULT_HISTORY_LIMIT : Number(raw);
  const data = await targetsService.getTargetsHistory(getScope(req), limit);
  successResponse(res, data);
});
