import { TRAVEL_HIDDEN_CODE } from "@shared/travel-data/travel-data.contract";

interface ErrorBody {
  code?: unknown;
  message?: unknown;
}

interface ErrorShapes {
  /** The shared axios client's interceptor rejects with a new Error carrying the response body here. */
  data?: ErrorBody;
  /** A raw AxiosError (a plain axios call, no interceptor). */
  response?: { data?: ErrorBody };
}

/**
 * When a quick-add names something the Super Admin hid (409 TRAVEL_HIDDEN) the server creates nothing. Returns the
 * text to show ("Costa is hidden by Super Admin and can't be used"), or null for any other error.
 */
export function hiddenItemMessage(err: unknown): string | null {
  const shapes = err as ErrorShapes | null;
  const body = shapes?.data ?? shapes?.response?.data;
  if (!body || body.code !== TRAVEL_HIDDEN_CODE) return null;
  return typeof body.message === "string" && body.message ? body.message : "This item is hidden by Super Admin and can't be used";
}
