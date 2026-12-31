import { usePortalAllTags } from "@/hooks/use-portal-api";
import { shouldOfferInterests } from "../lib/interests";

/** True unless there are no travel interests to choose from (the same tag list the first-login redirect reads). */
export function useOfferInterests(): boolean {
  const { data } = usePortalAllTags();
  return shouldOfferInterests(data?.length);
}
