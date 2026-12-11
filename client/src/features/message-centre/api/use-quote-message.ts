import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QuoteMessageInput } from "../types";
import { messageCentreKeys } from "./use-overview";
import { quoteMessageApi } from "./quote-message.api";

export const quoteMessageKeys = {
  settings: () => [...messageCentreKeys.all, "quote-message"] as const,
};

export function useQuoteMessage() {
  return useQuery({
    queryKey: quoteMessageKeys.settings(),
    queryFn: () => quoteMessageApi.get(),
    staleTime: 30_000,
  });
}

export function useSaveQuoteMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QuoteMessageInput) => quoteMessageApi.save(input),
    onSuccess: (saved) => {
      qc.setQueryData(quoteMessageKeys.settings(), saved);
    },
  });
}

export function useSendQuoteTest() {
  return useMutation({ mutationFn: () => quoteMessageApi.test() });
}
