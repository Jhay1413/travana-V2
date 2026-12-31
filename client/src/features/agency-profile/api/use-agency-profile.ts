import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgencyImageSlot } from "@shared/agency-profile/agency-profile.contract";
import { organizationKeys } from "@/features/organization/api/use-organization-queries";
import type { AgencyProfileView } from "../types";
import { agencyProfileApi } from "./agency-profile.api";

export const agencyProfileKeys = {
  all: ["agency-profile"] as const,
  current: () => [...agencyProfileKeys.all, "current"] as const,
};

export function useAgencyProfile() {
  return useQuery<AgencyProfileView>({ queryKey: agencyProfileKeys.current(), queryFn: agencyProfileApi.get });
}

export function useUpdateAgencyProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: agencyProfileApi.update,
    onSuccess: (data) => {
      queryClient.setQueryData<AgencyProfileView>(agencyProfileKeys.current(), data);
      void queryClient.invalidateQueries({ queryKey: agencyProfileKeys.current() });
      // The staff sidebar reads the logo and brand colour from the current organisation.
      void queryClient.invalidateQueries({ queryKey: organizationKeys.current() });
    },
  });
}

export function useUploadBrandImage() {
  return useMutation({
    mutationFn: ({ slot, file }: { slot: AgencyImageSlot; file: File }) => agencyProfileApi.uploadImage(slot, file),
  });
}

/** Best effort: a staged upload that cannot be removed does no harm, so a failure is not shown. */
export function useDiscardStagedImage() {
  return useMutation({ mutationFn: agencyProfileApi.discardStagedImage });
}
