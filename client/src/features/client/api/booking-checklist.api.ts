import axiosClient from "@/api/client/axios-client";
import { BOOKING_CHECKLIST_ENDPOINTS, CLIENT_FILE_ENDPOINTS, NEON_CLIENT_ENDPOINTS } from "@/api/endpoints";
import type {
  BookingDocFile,
  BookingDocSection,
  ChecklistMutationResponse,
  ChecklistStepActionBody,
  ClientBookingChecklistsResponse,
  SetBookingPassengersBody,
} from "@shared/booking-checklist";

/** The four sections a file can be uploaded into ("other" is only ever a place files already are). */
export type UploadSection = Exclude<BookingDocSection, "other">;

// The axios response interceptor unwraps the `{ success, data }` envelope, so `response.data` IS the payload.
export const bookingChecklistApi = {
  list: async (clientId: string): Promise<ClientBookingChecklistsResponse> => {
    const { data } = await axiosClient.get<ClientBookingChecklistsResponse>(NEON_CLIENT_ENDPOINTS.bookingChecklists(clientId));
    return data;
  },

  setPassengers: async (bookingId: string, body: SetBookingPassengersBody): Promise<ChecklistMutationResponse> => {
    const { data } = await axiosClient.put<ChecklistMutationResponse>(BOOKING_CHECKLIST_ENDPOINTS.passengers(bookingId), body);
    return data;
  },

  stepAction: async (bookingId: string, body: ChecklistStepActionBody): Promise<ChecklistMutationResponse> => {
    const { data } = await axiosClient.patch<ChecklistMutationResponse>(BOOKING_CHECKLIST_ENDPOINTS.steps(bookingId), body);
    return data;
  },

  upload: async (
    clientId: string,
    bookingId: string,
    section: UploadSection,
    files: File[],
    onProgress?: (percent: number) => void,
  ): Promise<{ files: BookingDocFile[] }> => {
    const form = new FormData();
    for (const file of files) form.append("files", file);
    form.append("section", section);
    const { data } = await axiosClient.post<{ files: BookingDocFile[] }>(CLIENT_FILE_ENDPOINTS.bookingUpload(clientId, bookingId), form, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      },
    });
    return data;
  },

  setVisibility: async (fileId: string, clientVisible: boolean): Promise<BookingDocFile> => {
    const { data } = await axiosClient.patch<BookingDocFile>(CLIENT_FILE_ENDPOINTS.byId(fileId), { clientVisible });
    return data;
  },

  deleteFile: async (fileId: string): Promise<void> => {
    await axiosClient.delete(CLIENT_FILE_ENDPOINTS.byId(fileId));
  },
};
