import { PROBATION_AGREEMENTS_NEEDED, summariseRepairedFields } from "../repair-candidates";

// Read-only list of fields whose live rule was auto-promoted from a repair candidate. No actions.
export function RepairedFieldsList({ config }: { config: unknown }) {
  const rows = summariseRepairedFields(config);
  if (rows.length === 0) return null;

  return (
    <div className="overflow-hidden rounded-xl border border-black/10" data-testid="repaired-fields">
      <div className="border-b border-black/5 bg-black/[0.02] px-3 py-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-black/50">Auto-repaired fields</div>
        <div className="text-[11px] text-black/45">
          An auto-repair lives only in the database until the spec is dumped into the seed file, so a fresh environment
          starts from the old rule and repairs again.
        </div>
      </div>
      <div className="divide-y divide-black/5">
        {rows.map((row) => (
          <div key={row.field} className="grid grid-cols-[130px_1fr_auto] items-center gap-2 px-3 py-2 text-xs">
            <div className="font-medium text-black/70">
              {row.label}
              {row.asBackup && <div className="text-[10px] font-normal text-black/45">Backup for a picked rule</div>}
            </div>
            <div className="text-black/50">
              {row.promotedAt
                ? `${row.onProbation ? `On probation (${Math.min(row.agreements, PROBATION_AGREEMENTS_NEEDED)} of ${PROBATION_AGREEMENTS_NEEDED} agreements)` : "Verified"} · ${row.successes} ok / ${row.failures} failed`
                : "rolled back"}
              {row.rolledBack > 0 ? ` · rolled back ${row.rolledBack}×` : ""}
            </div>
            <div className="text-[11px] text-black/40">
              {row.promotedAt ? `repaired ${new Date(row.promotedAt).toLocaleDateString()}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
