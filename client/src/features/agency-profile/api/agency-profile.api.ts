import type { AgencyImageSlot, AgencyProfilePatch } from "@shared/agency-profile/agency-profile.contract";
import axiosClient from "@/api/client/axios-client";
import { AGENCY_PROFILE_ENDPOINTS } from "@/api/endpoints";
import type { AgencyProfileView, UploadedBrandImage } from "../types";

// The axios response interceptor already unwraps the `{ success, data }` envelope.
export const agencyProfileApi = {
  get: async (): Promise<AgencyProfileView> => {
    const { data } = await axiosClient.get<AgencyProfileView>(AGENCY_PROFILE_ENDPOINTS.profile);
    return data;
  },
  update: async (patch: AgencyProfilePatch): Promise<AgencyProfileView> => {
    const { data } = await axiosClient.patch<AgencyProfileView>(AGENCY_PROFILE_ENDPOINTS.profile, patch);
    return data;
  },
  uploadImage: async (slot: AgencyImageSlot, file: File): Promise<UploadedBrandImage> => {
    const body = new FormData();
    body.append("file", file);
    const { data } = await axiosClient.post<UploadedBrandImage>(AGENCY_PROFILE_ENDPOINTS.image(slot), body, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  },
  discardStagedImage: async (url: string): Promise<void> => {
    await axiosClient.delete(AGENCY_PROFILE_ENDPOINTS.stagedImage, { params: { url } });
  },
};
