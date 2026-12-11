import axiosClient from "@/api/client/axios-client";
import type { QuoteMessageInput, QuoteMessageSettings, TestSendResult } from "../types";
import { MESSAGE_CENTRE_ENDPOINTS } from "./endpoints";

const ENDPOINTS = MESSAGE_CENTRE_ENDPOINTS.quoteMessage;

export const quoteMessageApi = {
  get: async (): Promise<QuoteMessageSettings> => {
    const { data } = await axiosClient.get<QuoteMessageSettings>(ENDPOINTS.settings);
    return data;
  },
  save: async (input: QuoteMessageInput): Promise<QuoteMessageSettings> => {
    const { data } = await axiosClient.put<QuoteMessageSettings>(ENDPOINTS.settings, input);
    return data;
  },
  /** Sends the saved message to the caller's own number. The server takes no recipient. */
  test: async (): Promise<TestSendResult> => {
    const { data } = await axiosClient.post<TestSendResult>(ENDPOINTS.test, {});
    return data;
  },
};
