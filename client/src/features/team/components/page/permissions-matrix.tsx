import { MATRIX_COLUMNS, PERMISSION_HELP, PERMISSION_KEYS, PERMISSION_LABEL, cellFor } from "../../lib/team-permissions";
import { roleName } from "../../lib/team-roles";
import { PermissionBox } from "./team-bits";

const COLS = "grid grid-cols-[minmax(0,2fr)_repeat(5,minmax(0,1fr))] gap-2";

/** The roles-by-permission table, read-only: no buttons, no pointer cursor. Counts are optional ("2 people"). */
export function PermissionsMatrix({ counts }: { counts?: Record<string, number> }) {
  return (
    <div className="overflow-x-auto" data-testid="permissions-matrix">
      <div role="table" aria-label="Permissions by role" className="min-w-[780px]">
        <div role="row" className={`${COLS} p-2 text-[12px] text-[#4B5563]`}>
          <span role="columnheader">Permission</span>
          {MATRIX_COLUMNS.map((r) => {
            const n = counts?.[r] ?? 0;
            return (
              <span key={r} role="columnheader" className="text-center" data-testid={`matrix-head-${r}`}>
                <b className="block text-[13px] font-semibold text-[#1F2937]">{roleName(r)}</b>
                {counts ? `${n} ${n === 1 ? "person" : "people"}` : ""}
              </span>
            );
          })}
        </div>
        {PERMISSION_KEYS.map((k) => (
          <div key={k} role="row" className={`${COLS} items-start border-t border-[#F1F4F8] px-2 py-1`} data-testid={`matrix-row-${k}`}>
            <span role="rowheader" className="py-2">
              <b className="font-medium">{PERMISSION_LABEL[k]}</b>
              <span className="block text-[12px] text-[#4B5563]">{PERMISSION_HELP[k]}</span>
            </span>
            {MATRIX_COLUMNS.map((r) => {
              const cell = cellFor(r, k);
              const state = cell.allowed ? "allowed" : "not allowed";
              return (
                <span key={r} role="cell" className="flex flex-col items-center gap-0.5 py-1">
                  <PermissionBox
                    allowed={cell.allowed}
                    size={44}
                    label={`${roleName(r)}: ${PERMISSION_LABEL[k]}, ${state}${cell.note ? ` (${cell.note})` : ""}`}
                    testId={`matrix-cell-${r}-${k}`}
                  />
                  {cell.note && (
                    <span className="text-center text-[11px] leading-tight text-[#6B7280]" data-testid={`matrix-note-${r}-${k}`}>
                      {cell.note}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="mb-0 mt-3 text-[12px] text-[#4B5563]">Referral partners only use the referral hub, so they have none of these.</p>
    </div>
  );
}
