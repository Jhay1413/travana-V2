import axiosClient from "@/api/client/axios-client";
import type { MessageCentreOverview } from "../types";
import { MESSAGE_CENTRE_ENDPOINTS } from "./endpoints";

export const messageCentreApi = {
  overview: async (): Promise<MessageCentreOverview> => {
    const { data } = await axiosClient.get<MessageCentreOverview>(MESSAGE_CENTRE_ENDPOINTS.overview);
    return data;
  },
};
