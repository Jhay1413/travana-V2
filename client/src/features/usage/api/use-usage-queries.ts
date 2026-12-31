import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import type { PlanFitView, UsageAlertSettings, UsageAlertSettingsView, UsageHistoryView, UsageMonthView } from "../types";
import { usageApi } from "./usage.api";

export const usageKeys = {
  all: ["usage"] as const,
  month: (month: string | undefined) => [...usageKeys.all, "month", month ?? "current"] as const,
  months: (months: number) => [...usageKeys.all, "months", months] as const,
  planFit: () => [...usageKeys.all, "plan-fit"] as const,
  alertSettings: () => [...usageKeys.all, "alert-settings"] as const,
};

export function useUsageMonth(month: string | undefined) {
  return useQuery<UsageMonthView>({
    queryKey: usageKeys.month(month),
    queryFn: () => usageApi.month(month),
    placeholderData: keepPreviousData,
  });
}

export function useUsageMonths(months: number) {
  return useQuery<UsageHistoryView>({ queryKey: usageKeys.months(months), queryFn: () => usageApi.months(months) });
}

export function usePlanFit() {
  return useQuery<PlanFitView>({ queryKey: usageKeys.planFit(), queryFn: usageApi.planFit });
}

export function useAlertSettings() {
  return useQuery<UsageAlertSettingsView>({ queryKey: usageKeys.alertSettings(), queryFn: usageApi.alertSettings });
}

/** The switch moves at once; a failed save puts it back and says so. */
export function useSaveAlertSettings() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const key = usageKeys.alertSettings();
  return useMutation<UsageAlertSettings, unknown, UsageAlertSettings, { previous: UsageAlertSettingsView | undefined }>({
    mutationFn: usageApi.saveAlertSettings,
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<UsageAlertSettingsView>(key);
      if (previous) queryClient.setQueryData<UsageAlertSettingsView>(key, { ...previous, ...next });
      return { previous };
    },
    onError: (err, _next, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast({ title: "Couldn't save that setting", description: requestErrorMessage(err, "Please try again."), variant: "destructive" });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}
