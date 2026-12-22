// Public surface of the lookups feature.
// Consumers should import from `@/features/lookups` rather than reaching into
// subpaths. Populated as part of the feature-based structure migration
// (see docs/client-structure-migration-plan.md).
export { lookupApi } from "./api/lookup.api";
export * from "./api/use-lookup-queries";
export { orderBoardBasisRows, PINNED_BOARD_BASIS_TYPES } from "./lib/board-basis-order";
export { countryToSetForDestination } from "./lib/destination-country";
export { withSavedOption } from "./lib/saved-option";
export { PendingCatalogueProvider, pendingOptionsFor, realIdOrUndefined, usePendingCatalogue } from "./lib/pending-catalogue-context";
export type {
  LookupBoardBasis,
  LookupCountry,
  LookupDestination,
  LookupPackageType,
  LookupResort,
} from "./api/lookup.api";
