import axiosClient from "@/api/client/axios-client";
import { STAFF_IMPORT_PAGE_URL } from "@/api/endpoints";
import type { SupplierScraperPicksResult } from "@/features/supplier-scraper";
import type {
  ImportValidation,
  PageCaptureImportInput,
  PageCaptureImportResult,
} from "./use-page-capture-import";

function isImportValidation(value: unknown): value is ImportValidation {
  if (!value || typeof value !== "object") return false;
  const v = value as { level?: unknown; issues?: unknown };
  return (
    (v.level === "ok" || v.level === "warn" || v.level === "error") &&
    Array.isArray(v.issues)
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function isPicksResult(value: unknown): value is SupplierScraperPicksResult {
  if (!value || typeof value !== "object") return false;
  const v = value as { applied?: unknown; problems?: unknown; preserved?: unknown };
  return Array.isArray(v.applied) && Array.isArray(v.problems) && Array.isArray(v.preserved);
}

/** Posts a captured page to an import endpoint and splits the response back into the quote and its side results. */
export async function importCapturedPage(url: string, input: PageCaptureImportInput): Promise<PageCaptureImportResult> {
  const { data } = await axiosClient.post<
    { success?: boolean; message?: string; data?: Record<string, unknown> } | Record<string, unknown>
  >(url, input);
  const envelope = data as { message?: string; data?: Record<string, unknown> };
  // The controller spreads `validation` (and, when picks were sent,
  // `picks`) alongside the quote's own fields inside `data` rather than
  // nesting it, so both have to be split back out here before the rest is
  // handed to the quote importer as if it were the raw scraped JSON.
  const payload = { ...((envelope?.data ?? data) as Record<string, unknown>) };
  const validation = payload.validation;
  delete payload.validation;
  const picks = payload.picks;
  delete payload.picks;
  const aiFilled = payload.aiFilled;
  delete payload.aiFilled;

  // Silent-discard guard (the whole reason this file's fields exist): if
  // THIS request carried picks but the response comes back with no `picks`
  // key at all, something between here and the server stripped them again —
  // exactly the class of bug that made pasting a picker payload into this
  // dialog a no-op with a success toast and zero rules ever written. Treat
  // that as a hard error rather than importing quietly, so a future
  // whitelist/validator regression is visible instead of silent.
  const hadPicks = Array.isArray(input.picked) && input.picked.length > 0;
  if (hadPicks && !isPicksResult(picks)) {
    throw new Error(
      "This paste included field picks, but the server's response didn't confirm applying them — the picks " +
        "may have been silently dropped. The deal was NOT loaded into the form; please report this instead of retrying.",
    );
  }

  return {
    quote: payload,
    message: envelope?.message ?? "",
    validation: isImportValidation(validation) ? validation : undefined,
    picks: isPicksResult(picks) ? picks : undefined,
    aiFilled: isStringArray(aiFilled) && aiFilled.length > 0 ? aiFilled : undefined,
  };
}

export const pageCaptureImportApi = {
  import: (input: PageCaptureImportInput): Promise<PageCaptureImportResult> => importCapturedPage(STAFF_IMPORT_PAGE_URL, input),
};
