import { PermissionList } from "../page/permission-list";
import { permissionRows } from "../../lib/team-permissions";
import { roleHelp, roleName } from "../../lib/team-roles";

/** Read-only: what the person's role(s) can do. Access follows the role; there are no per-person switches. */
export function PermissionsTab({ role, roles }: { role: string | null | undefined; roles?: readonly string[] }) {
  const held = [role ?? "agent", ...(roles ?? []).filter((r) => r !== role)];
  const referral = role === "referral_agent";
  return (
    <div data-testid="permissions-tab">
      <div className="rounded-xl border border-social-border bg-muted/40 px-4 py-3.5">
        <div className="text-[13px] font-semibold">{roleName(role)}</div>
        <p className="mt-0.5 text-[12px] text-social-muted" data-testid="permissions-copy">
          {roleHelp(role)} Access follows the role and cannot be changed per person yet.
        </p>
      </div>
      <div className="mt-3">
        <PermissionList rows={permissionRows(held)} referral={referral} idPrefix="drawer-perm" />
      </div>
    </div>
  );
}
