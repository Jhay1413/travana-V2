import { CardNote } from "@/components/shared/card-note";
import type { AttentionItem } from "../lib/attention";
import { CARD } from "./seg-button";

const DOT = {
  behind: "bg-[#FEE2E2] text-[#B91C1C]",
  mismatch: "bg-[#FEF3C7] text-[#92400E]",
  unset: "bg-[#FEF3C7] text-[#92400E]",
} as const;

export function AttentionCard({ items }: { items: AttentionItem[] }) {
  return (
    <section aria-labelledby="att" className={CARD} data-testid="targets-attention">
      <h2 id="att" className="m-0 text-[17px] font-semibold">
        Needs attention
      </h2>
      {items.length === 0 && <CardNote testId="targets-attention-empty">Nothing needs attention.</CardNote>}
      {items.map((a) => (
        <div key={a.key} className="mt-2.5 flex items-start gap-3 border-t border-[#E3E8EF] py-3" data-testid="targets-attention-item" data-kind={a.kind}>
          <span className={`grid h-8 w-8 flex-none place-items-center rounded-[10px] font-bold ${DOT[a.kind]}`}>{a.tag}</span>
          <div>
            <b className="font-semibold">{a.title}</b>
            <div className="text-[13px] text-[#4B5563]">{a.text}</div>
          </div>
        </div>
      ))}
    </section>
  );
}
