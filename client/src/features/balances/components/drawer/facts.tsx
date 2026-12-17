import { drawerFacts } from "../../lib/labels";
import type { BalanceDetail } from "../../types";

/** Agent, Passengers, Balance due, Departs in four small boxes. */
export function Facts({ detail, today }: { detail: BalanceDetail; today: string }) {
  return (
    <div className="grid grid-cols-2 gap-2" data-testid="drawer-facts">
      {drawerFacts(detail, today).map((f) => (
        <div key={f.k} className="rounded-[10px] bg-[#F8FAFC] px-3 py-2.5">
          <div className="text-[11px] text-[#4B5563]">{f.k}</div>
          <div className="text-[13px] font-semibold">{f.v}</div>
          <div className="min-h-[1em] text-[11px] font-semibold" style={{ color: f.c }}>
            {f.s}
          </div>
        </div>
      ))}
    </div>
  );
}
