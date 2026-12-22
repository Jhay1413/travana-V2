import { normaliseSupplierKey } from "@shared/isell-import/isell-supplier-name";
import type { IsellImportPreview, RememberIsellOperatorInput } from "../types";

/**
 * After a booking that was filled from iSell is SAVED: which operator pick to remember, or null. Remembered only when the staff
 * ended with an operator and either Travana could not match one (the staff picked it) or the staff changed the one it filled.
 * Nothing is remembered when the operator is still the one iSell filled, when none was chosen, or without an iSell supplier name.
 */
export function operatorToRemember(preview: IsellImportPreview | null | undefined, savedOperatorId: string | null | undefined): RememberIsellOperatorInput | null {
  if (!preview || !preview.isellSupplier || !savedOperatorId) return null;
  const filled = preview.form.tourOperatorId ?? "";
  const wasUnresolved = preview.unresolved.some((u) => u.field === "tourOperatorId");
  if (!wasUnresolved && savedOperatorId === filled) return null;
  if (wasUnresolved && !savedOperatorId) return null;
  return { supplierText: preview.isellSupplier, tourOperatorId: savedOperatorId };
}

export interface SavedStayRow {
  bookingRef: string;
  checkInDate: string;
  tourOperatorId: string;
}

/**
 * Every pick worth remembering: the main operator, and the operator picked on each hotel stay row (each row's own iSell supplier
 * text). A row is found again by its booking ref and check-in date. One supplier is remembered once (the first pick wins).
 */
export function operatorsToRemember(preview: IsellImportPreview | null | undefined, savedOperatorId: string | null | undefined, savedRows: readonly SavedStayRow[] = []): RememberIsellOperatorInput[] {
  if (!preview) return [];
  const out: RememberIsellOperatorInput[] = [];
  const seen = new Set<string>();
  const add = (input: RememberIsellOperatorInput | null): void => {
    if (!input) return;
    const key = normaliseSupplierKey(input.supplierText);
    if (key === "" || seen.has(key)) return;
    seen.add(key);
    out.push(input);
  };
  add(operatorToRemember(preview, savedOperatorId));
  for (const filled of preview.extraRowSuppliers ?? []) {
    const saved = savedRows.find((r) => r.bookingRef === filled.bookingRef && r.checkInDate === filled.checkInDate);
    if (!saved?.tourOperatorId) continue;
    // Unresolved by Travana (picked by staff) or changed by staff from what was filled.
    if (filled.operatorId === "" || saved.tourOperatorId !== filled.operatorId) add({ supplierText: filled.supplierText, tourOperatorId: saved.tourOperatorId });
  }
  return out;
}
