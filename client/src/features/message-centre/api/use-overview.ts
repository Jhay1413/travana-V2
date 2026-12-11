import { useQuery } from "@tanstack/react-query";
import { readApiError } from "../lib/api-error";
import { messageCentreApi } from "./message-centre.api";

/** Query keys for the Messages page. Tab packages add their own keys under `messageCentreKeys.all`. */
export const messageCentreKeys = {
  all: ["message-centre"] as const,
  overview: () => [...messageCentreKeys.all, "overview"] as const,
};

/** 404 / 501: the endpoint is not there yet, so retrying only delays the dashes. */
function isNotAvailable(error: unknown): boolean {
  const status = readApiError(error).status;
  return status === 404 || status === 501;
}

/** Hero numbers. A failure never breaks the page: the hero shows dashes and the tabs carry on. */
export function useMessageCentreOverview() {
  return useQuery({
    queryKey: messageCentreKeys.overview(),
    queryFn: () => messageCentreApi.overview(),
    staleTime: 30_000,
    retry: (failureCount, error) => !isNotAvailable(error) && failureCount < 1,
  });
}
