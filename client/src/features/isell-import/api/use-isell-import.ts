import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isellImportApi } from "./isell-import.api";

export const isellImportKeys = {
  all: ["isell-import"] as const,
  availability: () => [...isellImportKeys.all, "availability"] as const,
  operatorAliases: () => [...isellImportKeys.all, "operator-aliases"] as const,
};

/** Whether "Fill from iSell" is offered (hidden when iSell is off) and, when it is not usable yet, why. A 403 (a role that may not import) hides it too. */
export function useIsellImportAvailability(enabled = true) {
  return useQuery({ queryKey: isellImportKeys.availability(), queryFn: isellImportApi.availability, enabled, retry: false, staleTime: 60_000 });
}

/** Reads one HAY from iSell. Nothing is cached or invalidated: a booking is only written by the form's own Save. */
export function usePreviewFromIsell() {
  return useMutation({ mutationFn: (haysRef: string) => isellImportApi.preview(haysRef) });
}

/** The agency's remembered iSell operators (owner / shop managers). `enabled` keeps the call off for everyone else. */
export function useIsellOperatorAliases(enabled = true) {
  return useQuery({ queryKey: isellImportKeys.operatorAliases(), queryFn: isellImportApi.operatorAliases, enabled, retry: false });
}

export function useRememberIsellOperator() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: isellImportApi.rememberOperator,
    onSuccess: (list) => qc.setQueryData(isellImportKeys.operatorAliases(), list),
  });
}

export function useRemoveIsellOperatorAlias() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => isellImportApi.removeOperatorAlias(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: isellImportKeys.operatorAliases() }),
  });
}
