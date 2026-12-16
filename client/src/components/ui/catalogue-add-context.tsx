import { createContext, useContext, type ReactNode } from "react";

// Whether the "Add new ..." entry at the foot of a searchable dropdown may show. Everyone can add by default;
// the deal finder form switches it off, because a deal finder may pick from the catalogue but never grow it by hand.
const CatalogueAddContext = createContext(true);

export function CatalogueAddProvider({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  return <CatalogueAddContext.Provider value={allowed}>{children}</CatalogueAddContext.Provider>;
}

export function useCatalogueAddAllowed(): boolean {
  return useContext(CatalogueAddContext);
}
