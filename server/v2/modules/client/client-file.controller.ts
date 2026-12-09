import { Request, Response } from "express";
import { clientFileService } from "./client-file.service";
import { successResponse } from "../../utils/response";
import { getScope } from "../../utils/scope";
import type { UpdateFileBody } from "./client-file.validator";

export const clientFileController = {
  async list(req: Request, res: Response) {
    const files = await clientFileService.listByClientId(req.params.clientId as string, getScope(req));
    return successResponse(res, files, "Client files retrieved");
  },

  async upload(req: Request, res: Response) {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ success: false, message: "No file provided" });
    }
    const { title, category, allocationType, allocationId } = req.body;
    const row = await clientFileService.upload(
      req.params.clientId as string,
      file,
      { title, category, allocationType, allocationId },
      getScope(req),
    );
    return successResponse(res, row, "File uploaded", 201);
  },

  async uploadToBooking(req: Request, res: Response) {
    const files = Array.isArray(req.files) ? req.files : [];
    const data = await clientFileService.uploadToBooking(
      req.params.clientId as string,
      req.params.bookingId as string,
      files,
      (req.body as { section?: unknown } | undefined)?.section,
      getScope(req),
    );
    return successResponse(res, data, "Files uploaded", 201);
  },

  async update(req: Request, res: Response) {
    const data = await clientFileService.updateFile(req.params.id as string, req.body as UpdateFileBody, getScope(req));
    return successResponse(res, data, "File updated");
  },

  async download(req: Request, res: Response) {
    const inline = req.query.inline === "1" || req.query.disposition === "inline";
    const target = await clientFileService.getDownloadTarget(req.params.id as string, getScope(req), { inline });
    if (target.kind === "s3") {
      return res.redirect(target.url);
    }
    const disposition = inline ? "inline" : "attachment";
    res.setHeader("Content-Disposition", `${disposition}; filename*=UTF-8''${encodeURIComponent(target.originalName)}`);
    res.setHeader("Content-Type", target.mimeType);
    return res.sendFile(target.filePath);
  },

  async remove(req: Request, res: Response) {
    await clientFileService.delete(req.params.id as string, getScope(req));
    return res.status(204).send();
  },
};
