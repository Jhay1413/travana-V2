import { tagRepository } from "./tag.repository";
import { AppError } from "../../utils/error-handler";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";

export const tagService = {
  async getAllTags() {
    return await tagRepository.getAllTags();
  },

  async searchTags(query: string) {
    return await tagRepository.searchTags(query);
  },

  /**
   * Get tags for a specific quote
   */
  async getQuoteTags(quoteId: string) {
    return await tagRepository.getQuoteTags(quoteId);
  },

  /**
   * Update tags for a quote (replaces all existing tags)
   */
  async updateQuoteTags(quoteId: string, tagNames: string[]) {
    recordCatalogueCreates("tags", await tagRepository.replaceQuoteTags(quoteId, tagNames));
  },

  /** Detach one tag from one quote (the tag and other quotes are untouched). 404 if not attached. */
  async detachQuoteTag(quoteId: string, tagId: string) {
    const removed = await tagRepository.detachTagFromQuote(quoteId, tagId);
    if (!removed) throw new AppError("Tag not found on this quote", 404);
  },

  /**
   * Add tags to a new quote
   */
  async addQuoteTags(quoteId: string, tagNames: string[]) {
    recordCatalogueCreates("tags", await tagRepository.addTagsToQuote(quoteId, tagNames));
  },

  async getClientTags(clientId: string) {
    return await tagRepository.getClientTags(clientId);
  },

  async setClientTags(clientId: string, tagIds: string[]) {
    await tagRepository.setClientTags(clientId, tagIds);
  },

  async clientHasTags(clientId: string): Promise<boolean> {
    return await tagRepository.clientHasTags(clientId);
  },

  async getBookingTags(bookingId: string) {
    return await tagRepository.getBookingTags(bookingId);
  },

  async updateBookingTags(bookingId: string, tagNames: string[]) {
    recordCatalogueCreates("tags", await tagRepository.replaceBookingTags(bookingId, tagNames));
  },
};
