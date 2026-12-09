import { CARD } from "./team-bits";
import { PermissionsMatrix } from "./permissions-matrix";

/** The "Roles and permissions" card. */
export function PermissionsCard({ counts }: { counts: Record<string, number> }) {
  return (
    <section aria-labelledby="perm" className={CARD} data-testid="permissions-card">
      <div>
        <h2 id="perm" className="m-0 text-[18px] font-semibold">
          Roles and permissions
        </h2>
        <p className="mb-0 mt-0.5 text-[#4B5563]">What each role can do. Access follows the role and cannot be changed per person yet.</p>
      </div>
      <div className="mt-3.5">
        <PermissionsMatrix counts={counts} />
      </div>
    </section>
  );
}
