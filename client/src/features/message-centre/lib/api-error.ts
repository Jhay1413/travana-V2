/** What the page needs from a failed request, whichever shape the error arrives in. */
export interface ApiErrorInfo {
  /** The server's own words (it carries Meta's reason, the "used by" list, the 503 sentence), or null when it gave none. */
  message: string | null;
  status: number | undefined;
  /** The server's error code, e.g. TEMPLATE_IN_USE or auto_message_blocked. */
  code: string | undefined;
  /** Extra fields the server put on the error body, e.g. `reason` (auto_message_blocked) or `uses` (TEMPLATE_IN_USE). */
  details: Record<string, unknown>;
}

interface InterceptorShape {
  status?: unknown;
  data?: unknown;
}

interface AxiosShape {
  response?: { status?: unknown; data?: unknown };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const asText = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const asStatus = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

/**
 * Reads a failed request. The shared axios interceptor rejects with a plain Error carrying `.status`, `.code` and
 * `.data` (the response body), so that shape is read first; a raw AxiosError (`.response.status` / `.response.data`)
 * is the fallback.
 */
export function readApiError(err: unknown): ApiErrorInfo {
  if (!isRecord(err) && !(err instanceof Error)) return { message: null, status: undefined, code: undefined, details: {} };
  const wrapped = err as InterceptorShape & AxiosShape;
  const body = isRecord(wrapped.data) ? wrapped.data : isRecord(wrapped.response?.data) ? wrapped.response.data : {};
  return {
    message: asText(body.message) ?? asText(body.error),
    status: asStatus(wrapped.status) ?? asStatus(wrapped.response?.status),
    code: asText(body.code) ?? undefined,
    details: body,
  };
}

/** The server's own words, else a plain fallback. A bare "Request failed with status code 500" means nothing to staff. */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  return readApiError(err).message ?? fallback;
}
