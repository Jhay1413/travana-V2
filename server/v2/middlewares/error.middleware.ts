import { Request, Response, NextFunction } from "express";
import multer from "multer";
import { AppError } from "../utils/error-handler";

interface BodyParserError extends Error {
  type?: string;
  body?: unknown;
}

function isBodyParserError(err: Error): err is BodyParserError {
  const e = err as BodyParserError;
  return e.type === "entity.parse.failed" || e.type === "entity.too.large" || e.type === "encoding.unsupported" || e.type === "charset.unsupported" || "body" in e;
}

export const errorHandler = (
  err: Error | AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
      // Extra fields a route puts on its error (e.g. the Inbox conversation a moved Live Chat chat now lives in).
      ...(err.details ?? {}),
    });
  }

  if (err instanceof multer.MulterError) {
    const messages: Record<string, string> = {
      LIMIT_UNEXPECTED_FILE: "Too many files uploaded at once. Please upload up to 50 images at a time.",
      LIMIT_FILE_SIZE: "One or more files exceed the maximum allowed size.",
      LIMIT_FILE_COUNT: "Too many files uploaded.",
      LIMIT_PART_COUNT: "Upload payload too large.",
      LIMIT_FIELD_COUNT: "Too many form fields.",
    };
    return res.status(400).json({
      success: false,
      message: messages[err.code] || `Upload error: ${err.message}`,
    });
  }

  // A body-parser error (bad JSON, too large) carries the raw request body on `err.body`: it can hold a password or a token,
  // so only a short message is logged, never the error object.
  if (isBodyParserError(err)) {
    console.error(`[error] request body rejected: ${err.type ?? "body-parser"}`);
    return res.status(400).json({ success: false, message: "The request body could not be read" });
  }

  console.error(err);
  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};
