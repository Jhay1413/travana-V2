import { useMutation, useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { requestErrorMessage } from "@/lib/request-error";
import { saveBlob } from "@/lib/save-blob";
import type { ForwardMonthBookingsResponse, ForwardUpcomingResponse, ForwardsOverview } from "../types";
import { forwardsApi, UPCOMING_DAYS } from "./forwards.api";

export const forwardsKeys = {
  all: ["forwards"] as const,
  overview: () => [...forwardsKeys.all, "overview"] as const,
  upcoming: (days: number) => [...forwardsKeys.all, "upcoming", days] as const,
  monthBookings: (month: string) => [...forwardsKeys.all, "month-bookings", month] as const,
};

const STALE_MS = 60_000;

export function useForwardsOverview() {
  return useQuery<ForwardsOverview>({ queryKey: forwardsKeys.overview(), queryFn: forwardsApi.getOverview, staleTime: STALE_MS, retry: false });
}

export function useForwardsUpcoming() {
  return useQuery<ForwardUpcomingResponse>({
    queryKey: forwardsKeys.upcoming(UPCOMING_DAYS),
    queryFn: () => forwardsApi.getUpcoming(UPCOMING_DAYS),
    staleTime: STALE_MS,
    retry: false,
  });
}

/** The bookings that pay in one month; idle until a month is chosen. */
export function useForwardsMonthBookings(month: string | null) {
  return useQuery<ForwardMonthBookingsResponse>({
    queryKey: forwardsKeys.monthBookings(month ?? ""),
    queryFn: () => forwardsApi.getMonthBookings(month ?? ""),
    enabled: month !== null,
    staleTime: STALE_MS,
    retry: false,
  });
}

/** Downloads the forwards CSV. */
export function useExportForwards() {
  const { toast } = useToast();
  return useMutation({
    mutationFn: () => forwardsApi.exportCsv(),
    onSuccess: ({ blob, filename }) => saveBlob(blob, filename),
    onError: (err) =>
      toast({ title: "Couldn't export forwards", description: requestErrorMessage(err, "Please try again in a moment."), variant: "destructive" }),
  });
}
