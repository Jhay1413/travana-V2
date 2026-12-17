import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BookingDocFile, ChecklistMutationResponse, ChecklistStepActionBody, ClientBookingChecklistsResponse } from "@shared/booking-checklist";
import { departuresKeys } from "@/features/departures";
import { BOOKING_CHECKLISTS_KEY } from "@/lib/booking-checklist-key";
import { bookingChecklistApi, type UploadSection } from "./booking-checklist.api";

export const bookingChecklistKeys = {
  all: BOOKING_CHECKLISTS_KEY,
  byClient: (clientId: string) => [...bookingChecklistKeys.all, clientId] as const,
};

/** The Bookings tab: one card per live booking. Always refetched on open, because passports and files change it. */
export function useClientBookingChecklists(clientId: string) {
  return useQuery<ClientBookingChecklistsResponse>({
    queryKey: bookingChecklistKeys.byClient(clientId),
    queryFn: () => bookingChecklistApi.list(clientId),
    enabled: !!clientId,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

export interface UploadVars {
  bookingId: string;
  section: UploadSection;
  files: File[];
  onProgress?: (percent: number) => void;
}

/** Writes on the Bookings tab. Each one refreshes this tab, the client's files and the Departures lists before it settles. */
export function useBookingChecklistMutations(clientId: string) {
  const queryClient = useQueryClient();

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: bookingChecklistKeys.byClient(clientId) }),
      queryClient.invalidateQueries({ queryKey: ["client-files", clientId] }),
      queryClient.invalidateQueries({ queryKey: departuresKeys.all }),
    ]);
  };

  /** Show the answer at once, then let the refetch confirm it. */
  const applyCard = (result: ChecklistMutationResponse) => {
    queryClient.setQueryData<ClientBookingChecklistsResponse>(bookingChecklistKeys.byClient(clientId), (old) =>
      old ? { bookings: old.bookings.map((b) => (b.bookingId === result.booking.bookingId ? result.booking : b)) } : old,
    );
  };

  const setPassengers = useMutation<ChecklistMutationResponse, unknown, { bookingId: string; passengerIds: string[] | null }>({
    mutationFn: ({ bookingId, passengerIds }) => bookingChecklistApi.setPassengers(bookingId, { passengerIds }),
    onSuccess: async (result) => {
      applyCard(result);
      await refreshAll();
    },
  });

  const stepAction = useMutation<ChecklistMutationResponse, unknown, { bookingId: string; body: ChecklistStepActionBody }>({
    mutationFn: ({ bookingId, body }) => bookingChecklistApi.stepAction(bookingId, body),
    onSuccess: async (result) => {
      applyCard(result);
      await refreshAll();
    },
  });

  const upload = useMutation<{ files: BookingDocFile[] }, unknown, UploadVars>({
    mutationFn: ({ bookingId, section, files, onProgress }) => bookingChecklistApi.upload(clientId, bookingId, section, files, onProgress),
    onSuccess: refreshAll,
  });

  const setVisibility = useMutation<BookingDocFile, unknown, { bookingId: string; fileId: string; clientVisible: boolean }>({
    mutationFn: ({ fileId, clientVisible }) => bookingChecklistApi.setVisibility(fileId, clientVisible),
    onSuccess: refreshAll,
  });

  const removeFile = useMutation<void, unknown, { bookingId: string; fileId: string }>({
    mutationFn: ({ fileId }) => bookingChecklistApi.deleteFile(fileId),
    onSuccess: refreshAll,
  });

  return { setPassengers, stepAction, upload, setVisibility, removeFile };
}
