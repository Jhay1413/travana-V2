import { summariseRepairCandidates } from "../repair-candidates";

// Read-only list of record-only repair candidates (config.repairCandidates). Counts only:
// the hashed capture / agency keys are never shown. No actions.
export function RepairCandidatesList({ config }: { config: unknown }) {
  const rows = summariseRepairCandidates(config);
  if (rows.length === 0) return null;

  return (
    <div className="overflow-hidden rounded-xl border border-black/10" data-testid="repair-candidates">
      <div className="border-b border-black/5 bg-black/[0.02] px-3 py-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-black/50">Repair candidates</div>
        <div className="text-[11px] text-black/45">
          Possible replacement rules learned from AI reads. Recorded only; they do not affect imports.
        </div>
      </div>
      <div className="divide-y divide-black/5">
        {rows.map((row, i) => (
          <div key={`${row.field}-${i}`} className="grid grid-cols-[130px_1fr_auto] items-center gap-2 px-3 py-2 text-xs">
            <div className="font-medium text-black/70">{row.label}</div>
            <div className="text-black/50">
              {row.strategy} · {row.confirmations} confirmed / {row.misses} missed · {row.pages}{" "}
              {row.pages === 1 ? "page" : "pages"}, {row.agencies} {row.agencies === 1 ? "agency" : "agencies"}
            </div>
            <div className="text-[11px] text-black/40">
              {row.lastSeenAt ? `last seen ${new Date(row.lastSeenAt).toLocaleDateString()}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
