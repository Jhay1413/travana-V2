import { quotePublicRepository } from '../quote/quote-public.repository';
import { quoteMessageRepository } from '../quote-message/quote-message.repository';
import { linkValidUntilFrom } from '../quote-message/quote-message.types';

/**
 * When the link of a quote being sent now stops opening. Only an agency that has saved its quote message settings has
 * an end date; with no settings row (or no table yet) this is undefined and the column is left alone, so the link
 * never ends, exactly as before.
 */
async function linkValidUntilForSend(quoteId: string): Promise<Date | undefined> {
  const orgId = await quoteMessageRepository.findOrgIdByQuote(quoteId);
  if (!orgId) return undefined;
  const settings = await quoteMessageRepository.findByOrg(orgId);
  return settings ? linkValidUntilFrom(new Date(), settings.linkDays) : undefined;
}

export const quoteShareRepository = {
  getAgentUserIdByQuoteId: (quoteId: string) =>
    quotePublicRepository.getAgentUserIdByQuoteId(quoteId),

  setToken: (quoteId: string) =>
    quotePublicRepository.setToken(quoteId),

  getViewStats: (quoteId: string) =>
    quotePublicRepository.getViewStats(quoteId),

  getCustomerActions: (quoteId: string) =>
    quotePublicRepository.getCustomerActions(quoteId),

  updateSentInfo: async (quoteId: string, sentVia: string) =>
    quotePublicRepository.updateSentInfo(quoteId, sentVia, await linkValidUntilForSend(quoteId)),
};
