import { createContext, useContext, type ReactNode } from "react";
import { isPendingCatalogueId, pendingOptionLabel, pendingToken, type PendingCatalogueEntry } from "@shared/isell-import/isell-pending-catalogue.contract";

// Hotels, resorts and room types that Fill from iSell proposed and that are added to the catalogue only when the booking is saved.
// The booking form provides them here; the pickers (shared with the quote form, where the list is always empty) show the one a field
// holds as "<name> · New — added when you save". Picking a real option replaces the value, so the proposal is dropped by itself.

const PendingCatalogueContext = createContext<readonly PendingCatalogueEntry[]>([]);

export function PendingCatalogueProvider({ entries, children }: { entries: readonly PendingCatalogueEntry[]; children: ReactNode }) {
  return <PendingCatalogueContext.Provider value={entries}>{children}</PendingCatalogueContext.Provider>;
}

export function usePendingCatalogue(): readonly PendingCatalogueEntry[] {
  return useContext(PendingCatalogueContext);
}

export interface PendingPickerOption {
  value: string;
  label: string;
}

/** The synthetic option for a field value that is a pending id (empty list otherwise), to append to the picker's real options. */
export function pendingOptionsFor(entries: readonly PendingCatalogueEntry[], kind: PendingCatalogueEntry["kind"], value: string | null | undefined): PendingPickerOption[] {
  if (!isPendingCatalogueId(value)) return [];
  const entry = entries.find((e) => e.token === pendingToken(value) && e.kind === kind);
  return entry ? [{ value, label: pendingOptionLabel(entry.name) }] : [];
}

/** The pending id to leave out of requests (a lookup by id or a search filter must never be sent "new:..."). */
export function realIdOrUndefined(value: string | null | undefined): string | undefined {
  return value && !isPendingCatalogueId(value) ? value : undefined;
}
