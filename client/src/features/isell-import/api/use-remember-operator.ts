import { useCallback } from "react";
import { operatorsToRemember, type SavedStayRow } from "../lib/remember-operator";
import type { IsellImportPreview } from "../types";
import { useRememberIsellOperator } from "./use-isell-import";

/**
 * Returns `remember(preview, savedOperatorId, savedStayRows)`: call it after a booking filled from iSell was saved. It remembers the staff's
 * operator pick for the iSell supplier name when that is worth remembering (see operatorToRemember). Never fails the save and
 * says nothing when it cannot.
 */
export function useRememberOperatorAfterSave() {
  const { mutate } = useRememberIsellOperator();
  return useCallback(
    (preview: IsellImportPreview | null | undefined, savedOperatorId: string | null | undefined, savedRows: readonly SavedStayRow[] = []) => {
      for (const input of operatorsToRemember(preview, savedOperatorId, savedRows)) mutate(input);
    },
    [mutate],
  );
}
