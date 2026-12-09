import type { PermissionRow } from "../../lib/team-permissions";
import { PermissionBox } from "./team-bits";

/** "What they can do": the five permissions for someone's role(s), read-only. */
export function PermissionList({ rows, referral, idPrefix = "perm", referralTestId }: { rows: PermissionRow[]; referral: boolean; idPrefix?: string; referralTestId?: string }) {
  if (referral) {
    return (
      <p className="mb-0 mt-2 text-[13px] text-[#4B5563]" data-testid={referralTestId ?? `${idPrefix}-referral-note`}>
        Referral hub only
      </p>
    );
  }
  return (
    <>
      {rows.map((p) => (
        <div
          key={p.key}
          className="mt-2 flex items-center justify-between gap-3 border-t border-[#F1F4F8] pt-2"
          data-testid={`${idPrefix}-row-${p.key}`}
          data-allowed={p.allowed ? "true" : "false"}
        >
          <span className="text-[13px]">
            {p.label}
            {p.note && <span className="text-[12px] text-[#4B5563]"> · {p.note}</span>}
          </span>
          <PermissionBox
            allowed={p.allowed}
            size={28}
            label={`${p.label}, ${p.allowed ? "allowed" : p.note ? `not allowed (${p.note})` : "not allowed"}`}
            testId={`${idPrefix}-box-${p.key}`}
          />
        </div>
      ))}
    </>
  );
}
