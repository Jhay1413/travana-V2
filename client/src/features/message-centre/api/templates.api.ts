import axiosClient from "@/api/client/axios-client";
import type { MessageDetailKey, MessageTemplateItem, TemplateDraftInput } from "../types";
import { MESSAGE_CENTRE_ENDPOINTS } from "./endpoints";

const E = MESSAGE_CENTRE_ENDPOINTS.templates;

export interface TemplateList {
  channelId: string;
  items: MessageTemplateItem[];
}

export const templatesApi = {
  list: async (channelId: string): Promise<TemplateList> => {
    const { data } = await axiosClient.get<TemplateList>(E.list, { params: { channelId } });
    return data;
  },
  sync: async (channelId: string): Promise<TemplateList> => {
    const { data } = await axiosClient.post<TemplateList>(E.sync, { channelId });
    return data;
  },
  createDraft: async (input: TemplateDraftInput): Promise<MessageTemplateItem> => {
    const { data } = await axiosClient.post<MessageTemplateItem>(E.drafts, input);
    return data;
  },
  updateDraft: async (draftId: string, input: TemplateDraftInput): Promise<MessageTemplateItem> => {
    const { data } = await axiosClient.put<MessageTemplateItem>(E.draft(draftId), input);
    return data;
  },
  deleteDraft: async (draftId: string): Promise<{ removed: true }> => {
    const { data } = await axiosClient.delete<{ removed: true }>(E.draft(draftId));
    return data;
  },
  submitDraft: async (draftId: string): Promise<MessageTemplateItem> => {
    const { data } = await axiosClient.post<MessageTemplateItem>(E.submit(draftId));
    return data;
  },
  saveLiveDetails: async (templateId: string, channelId: string, details: MessageDetailKey[]): Promise<MessageTemplateItem> => {
    const { data } = await axiosClient.put<MessageTemplateItem>(E.liveDetails(templateId), { channelId, details });
    return data;
  },
  deleteLive: async (templateId: string, channelId: string): Promise<{ removed: true }> => {
    const { data } = await axiosClient.delete<{ removed: true }>(E.live(templateId), { params: { channelId } });
    return data;
  },
};
