import { CardNote } from "@/components/shared/card-note";
import type { PaceBand, PaceRow } from "../lib/pace";
import { CARD } from "./seg-button";

const TEXT: Record<PaceBand, string> = { hit: "text-[#047857]", near: "text-[#92400E]", miss: "text-[#B91C1C]" };
const FILL: Record<PaceBand, string> = { hit: "bg-[#10B981]", near: "bg-[#F59E0B]", miss: "bg-[#EF4444]" };

export function PaceCard({ year, rows }: { year: number; rows: PaceRow[] }) {
  return (
    <section aria-labelledby="lead" className={CARD} data-testid="targets-pace">
      <h2 id="lead" className="m-0 text-[17px] font-semibold">
        Against pace, {year}
      </h2>
      <p className="mb-2 mt-0.5 text-[13px] text-[#4B5563]">Profit so far against where target says they should be by today</p>
      {rows.length === 0 && <CardNote testId="targets-pace-empty">No profit targets set yet.</CardNote>}
      {rows.map((r) => (
        <div key={r.key} className="flex flex-col gap-[5px] py-2" data-testid="targets-pace-row" data-key={r.key}>
          <div className="flex justify-between gap-2">
            <span>{r.name}</span>
            <b className={`font-semibold ${TEXT[r.band]}`} data-testid="targets-pace-pct">
              {r.pct}
            </b>
          </div>
          <span className="relative block h-2 overflow-hidden rounded-full bg-[#F1F4F8]">
            <span className={`absolute inset-y-0 left-0 rounded-full ${FILL[r.band]}`} style={{ width: `${r.width}%` }} />
          </span>
        </div>
      ))}
    </section>
  );
}
