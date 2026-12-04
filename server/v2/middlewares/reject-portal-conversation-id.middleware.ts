import type { NextFunction, Request, Response } from "express";
import { AppError } from "../utils/error-handler";
import { isPortalConversationId } from "../utils/portal-conversation-id";

// A customer's portal chat has the Inbox id "portal:<clientId>". It exists only in our database, so it must never reach
// SendSeven. Every SendSeven-backed route that takes a conversation id mounts this BEFORE its handlers: it looks at the
// path segments, at every query/body field whose name mentions a conversation (a single id or a list of ids) and answers
// 400, so no handler (and no proxied call) ever runs with one.

const REJECTION = "Portal conversations are not handled by this endpoint";

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function carriesPortalId(value: unknown): boolean {
  if (typeof value === "string") return isPortalConversationId(value.trim());
  if (Array.isArray(value)) return value.some(carriesPortalId);
  return false;
}

function fieldsCarryPortalId(fields: unknown): boolean {
  if (!fields || typeof fields !== "object") return false;
  return Object.entries(fields as Record<string, unknown>).some(
    ([key, value]) => /conversation/i.test(key) && carriesPortalId(value),
  );
}

export function rejectPortalConversationId(req: Request, _res: Response, next: NextFunction): void {
  const inPath = req.path.split("/").some((segment) => isPortalConversationId(decoded(segment)));
  if (inPath || fieldsCarryPortalId(req.query) || fieldsCarryPortalId(req.body)) {
    return next(new AppError(REJECTION, 400));
  }
  next();
}
