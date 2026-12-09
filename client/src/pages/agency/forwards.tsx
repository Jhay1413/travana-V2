import { useRole } from "@/hooks/use-role";
import { ForwardsPage } from "@/features/forwards";
import { OwnerOnlyGate } from "@/features/organization/components/agency/OwnerOnlyGate";

export default function AgencyForwardsPage() {
  const { can } = useRole();
  if (!can("admin", "financials")) return <OwnerOnlyGate />;

  return <ForwardsPage />;
}
