import type { Request, Response } from "express";
import type { RememberIsellOperatorInput } from "@shared/isell-import/isell-operator-alias.contract";
import { asyncHandler } from "../../utils/async-handler";
import { getScope } from "../../utils/scope";
import { successResponse } from "../../utils/response";
import { isellOperatorAliasService } from "./isell-operator-alias.service";

// HTTP only.
export const isellOperatorAliasController = {
  list: asyncHandler(async (req: Request, res: Response) => successResponse(res, await isellOperatorAliasService.list(getScope(req)), "Remembered iSell operators retrieved")),

  remember: asyncHandler(async (req: Request, res: Response) => successResponse(res, await isellOperatorAliasService.remember(getScope(req), req.body as RememberIsellOperatorInput), "iSell operator remembered")),

  remove: asyncHandler(async (req: Request, res: Response) => {
    await isellOperatorAliasService.remove(getScope(req), String(req.params.id));
    return successResponse(res, { removed: true }, "iSell operator forgotten");
  }),
};
