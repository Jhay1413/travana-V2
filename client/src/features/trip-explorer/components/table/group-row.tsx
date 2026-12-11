/** A group's header line: its name and count on the left, its price and profit on the right. */
export function GroupRow({ label, count, totals }: { label: string; count: string; totals: string }) {
  return (
    <div role="row" className="flex justify-between gap-2.5 border-t border-[#EEF1F5] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
      <span role="rowheader">
        <b className="font-semibold text-[#111827]">{label}</b> <span className="text-[#4B5563]">{count}</span>
      </span>
      <span className="text-[#374151]">{totals}</span>
    </div>
  );
}
