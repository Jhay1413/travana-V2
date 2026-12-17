// Public surface of the quote feature.
// Consumers should import from `@/features/quote` rather than reaching into
// subpaths. Populated as part of the feature-based structure migration
// (see docs/client-structure-migration-plan.md).
export * from "./types";
export { quoteApi } from "./api/quote.api";
export * from "./api/use-quote-queries";
export * from "./api/use-quote-public-queries";
export * from "./api/use-quote-share-queries";
export * from "./api/use-quote-mutations";
export * from "./api/use-quote-image-mutations";
export { buildQuoteInitialValuesFromEnquiry } from "./lib/enquiry-to-quote";
export { QuoteCreateDialog } from "./components/quote-create-dialog";
export { totalPerTraveller } from "./lib/pricing";
export { holidayKindFromName } from "./lib/quote-form-sections";
export { importCapturedPage } from "./api/page-capture-import.api";
export type { PageCaptureImportInput, PageCaptureImportResult } from "./api/use-page-capture-import";
export { COMMUNITY_CAPTION_MAX, COMMUNITY_HOOK_MAX, COMMUNITY_HOOK_SUGGESTIONS, COMMUNITY_WHO_FOR_OPTIONS } from "./lib/form-variant";
export { DEAL_FINDER_MAX_IMAGES, capImportedUrls, imageLimitNote, overImageLimit } from "./lib/form-variant";
export { QuoteRHFForm } from "./components/quote-rhf-form";
export { QuoteFormSourcesProvider, useQuoteFormSources, DEFAULT_QUOTE_FORM_SOURCES } from "./lib/form-sources";
export type { QuoteFormSources, ImportSupplier, SourceQuery } from "./lib/form-sources";
export { uploadImagesDirect } from "./api/upload-images-direct";
export { orderedImageUrls, type FormImageItem } from "./lib/form-images";
export { ConvertEnquiryQuoteDialog } from "./components/convert-enquiry-quote-dialog";
export type { ConvertEnquiryQuoteDialogProps } from "./components/convert-enquiry-quote-dialog";
