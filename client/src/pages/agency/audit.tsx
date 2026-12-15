import { useRole } from "@/hooks/use-role";
import { OwnerOnlyGate } from "@/features/organization/components/agency/OwnerOnlyGate";
import { AgencyAuditPage as AuditLog } from "@/features/activity-log";

export default function AgencyAuditPage() {
  const { can } = useRole();
  if (!can("admin", "audit")) return <OwnerOnlyGate />;
  return <AuditLog />;
}
