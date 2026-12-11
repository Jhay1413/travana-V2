import axiosClient from "@/api/client/axios-client";
import type {
  AutoMessageItem,
  AutoMessageKey,
  AutoMessageUpdate,
  AutoMessagesView,
  TestSendResult,
  UpcomingSends,
} from "../types";
import { MESSAGE_CENTRE_ENDPOINTS } from "./endpoints";

const E = MESSAGE_CENTRE_ENDPOINTS.autoMessages;

export const autoMessagesApi = {
  list: async (): Promise<AutoMessagesView> => {
    const { data } = await axiosClient.get<AutoMessagesView>(E.list);
    return data;
  },
  update: async (key: AutoMessageKey, input: AutoMessageUpdate): Promise<AutoMessageItem> => {
    const { data } = await axiosClient.put<AutoMessageItem>(E.byKey(key), input);
    return data;
  },
  setSwitch: async (key: AutoMessageKey, on: boolean): Promise<AutoMessageItem> => {
    const { data } = await axiosClient.put<AutoMessageItem>(E.switch(key), { on });
    return data;
  },
  setQuietHours: async (on: boolean): Promise<AutoMessagesView["quietHours"]> => {
    const { data } = await axiosClient.put<AutoMessagesView["quietHours"]>(E.quietHours, { on });
    return data;
  },
  upcoming: async (key: AutoMessageKey): Promise<UpcomingSends> => {
    const { data } = await axiosClient.get<UpcomingSends>(E.upcoming(key));
    return data;
  },
  /** Sends the saved message to the caller's own number. The server takes no recipient. */
  test: async (key: AutoMessageKey): Promise<TestSendResult> => {
    const { data } = await axiosClient.post<TestSendResult>(E.test(key), {});
    return data;
  },
};
