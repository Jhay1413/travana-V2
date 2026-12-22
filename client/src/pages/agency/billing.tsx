import { useRole } from "@/hooks/use-role";
import { BillingPage } from "@/features/billing";
import { OwnerOnlyGate } from "@/features/organization/components/agency/OwnerOnlyGate";

// Wiring only: the owner gate, then the Billing feature. Every org_admin counts as the owner.
export default function AgencyBillingPage() {
  const { can } = useRole();
  if (!can("admin", "billing")) return <OwnerOnlyGate />;
  return <BillingPage />;
}
