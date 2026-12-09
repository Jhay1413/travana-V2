/**
 * With `responseType: "blob"` a JSON error body arrives as a Blob, so its message and code are unreadable.
 * Returns the parsed object when `data` is a JSON Blob, else undefined.
 */
export async function readBlobJsonBody(data: unknown): Promise<Record<string, unknown> | undefined> {
  if (typeof Blob === "undefined" || !(data instanceof Blob)) return undefined;
  if (!data.type.toLowerCase().includes("json")) return undefined;
  try {
    const parsed: unknown = JSON.parse(await data.text());
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Replaces a failed response's Blob body with its parsed JSON so the error handlers can see message and code. */
export async function unwrapBlobErrorBody(error: { response?: { data?: unknown } }): Promise<void> {
  const parsed = await readBlobJsonBody(error.response?.data);
  if (parsed && error.response) error.response.data = parsed;
}
