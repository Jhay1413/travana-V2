import { AgencyProfilePage as AgencyProfile } from "@/features/agency-profile";
import { OwnerOnlyGate } from "@/features/organization/components/agency/OwnerOnlyGate";
import { useRole } from "@/hooks/use-role";

export default function AgencyProfilePage() {
  const { can } = useRole();
  if (!can("admin", "branding")) return <OwnerOnlyGate />;
  return <AgencyProfile />;
}
