import { createContext, useContext, type ReactNode } from "react";
import { useAirports, useMostUsedDepartureAirportIds, useTourOperators } from "@/hooks/queries";
import { useSupplierScrapers, type SupplierScraper } from "@/features/supplier-scraper";
import { STAFF_MAP_TO_IDS_URL, STAFF_PRESIGN_URL } from "@/api/endpoints";
import { mapToIdsAt, type JsonMappingInput, type JsonMappingResult } from "@/features/json-mapper/api/json-mapper.api";
import { pageCaptureImportApi } from "@/features/quote/api/page-capture-import.api";
import type { PageCaptureImportInput, PageCaptureImportResult } from "@/features/quote/api/use-page-capture-import";
import type { Airport } from "@/features/airport/types";
import type { TourOperator } from "@/features/tour-operator";

/** The part of a supplier scraper the Import Deal bar reads. */
export type ImportSupplier = Pick<SupplierScraper, "supplierKey" | "supplierName" | "isActive">;

/** What the form reads from a lookup hook: just the data. Each source returns it from its own endpoint. */
export interface SourceQuery<T> {
  data: T | undefined;
}

/**
 * Where the quote form gets its org-scoped lookups and import calls. The default is exactly what the staff
 * quote, booking and social-quote forms have always used. The deal finder has no agency, so its dialog
 * provides the same shapes from the /deal-finder endpoints.
 *
 * The hook members are called as hooks, so a provider must pass the same function on every render.
 */
export interface QuoteFormSources {
  useTourOperators: () => SourceQuery<TourOperator[]>;
  useAirports: () => SourceQuery<Airport[]>;
  useMostUsedDepartureAirportIds: () => SourceQuery<string[]>;
  useSupplierScrapers: () => SourceQuery<ImportSupplier[]>;
  importPage: (input: PageCaptureImportInput) => Promise<PageCaptureImportResult>;
  mapToIds: (input: JsonMappingInput) => Promise<JsonMappingResult>;
  presignUrl: string;
}

export const DEFAULT_QUOTE_FORM_SOURCES: QuoteFormSources = {
  useTourOperators,
  useAirports,
  useMostUsedDepartureAirportIds,
  useSupplierScrapers,
  importPage: pageCaptureImportApi.import,
  mapToIds: (input) => mapToIdsAt(STAFF_MAP_TO_IDS_URL, input),
  presignUrl: STAFF_PRESIGN_URL,
};

const QuoteFormSourcesContext = createContext<QuoteFormSources>(DEFAULT_QUOTE_FORM_SOURCES);

export function QuoteFormSourcesProvider({ sources, children }: { sources: QuoteFormSources; children: ReactNode }) {
  return <QuoteFormSourcesContext.Provider value={sources}>{children}</QuoteFormSourcesContext.Provider>;
}

export function useQuoteFormSources(): QuoteFormSources {
  return useContext(QuoteFormSourcesContext);
}
