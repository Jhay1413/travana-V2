import { OwnerOnlyGate } from "@/features/organization/components/agency/OwnerOnlyGate";
import { UsagePage } from "@/features/usage";
import { useRole } from "@/hooks/use-role";

export default function AgencyUsagePage() {
  const { can } = useRole();
  if (!can("admin", "billing")) return <OwnerOnlyGate />;
  return <UsagePage />;
}
