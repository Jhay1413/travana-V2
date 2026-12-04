interface IdRef {
  id?: string | null;
}

export interface CreateDealResponse {
  quote?: IdRef | null;
  quotes?: IdRef[] | null;
}

/**
 * The id of the quote a create-deal call just made. Creating a deal with a quote answers
 * `{ transaction, quote }` (one `quote`); a fetched deal carries a `quotes` list instead.
 */
export function createdQuoteId(response: CreateDealResponse | null | undefined): string | undefined {
  return response?.quote?.id ?? response?.quotes?.[0]?.id ?? undefined;
}
