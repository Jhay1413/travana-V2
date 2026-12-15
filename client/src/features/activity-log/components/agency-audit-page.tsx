import { ACTIVITY_LOG_RETENTION_DAYS } from "@shared/activity-log/activity-log.contract";
import { ActivityLogPanel } from "./activity-log-panel";

/** The agency owner's page: everything people did in their agency during the retention window. */
export function AgencyAuditPage() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="m-0 text-[28px] font-semibold" data-testid="text-audit-title">Audit log</h1>
        <p className="mb-0 mt-1 text-[#4B5563]" data-testid="text-audit-subtitle">
          Everything people did in your agency in the last {ACTIVITY_LOG_RETENTION_DAYS} days.
        </p>
      </div>
      <ActivityLogPanel />
    </div>
  );
}
