import { useCurrentUser } from "@/hooks/queries";
import { useAuthStore } from "@/stores/auth-store";
import { sessionHasOrg } from "@/config/deal-finder-access";

/** False only for a user known to belong to no agency (a deal finder); uses the persisted profile while the session loads. */
export function useHasOrg(): boolean {
  const { data: currentUser } = useCurrentUser();
  const storedUser = useAuthStore((s) => s.user);
  return sessionHasOrg(currentUser, storedUser);
}
