import { cn } from "@/lib/utils";
import { bucketTiles, toggleBucket, type BucketTile } from "../lib/status";
import type { BalanceFilter, BalanceSummary } from "../types";
import { FOCUS } from "./classes";

interface BucketTilesProps {
  summary: BalanceSummary;
  filter: BalanceFilter;
  onFilter: (filter: BalanceFilter) => void;
}

/** Three toggle tiles (Overdue, Due this week, Due within a month) and the Due later figure. Pressing the active one clears it. */
export function BucketTiles({ summary, filter, onFilter }: BucketTilesProps) {
  return (
    <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4" data-testid="balances-tiles">
      {bucketTiles(summary, filter).map((t) => {
        const target = t.filter;
        if (!target) {
          return (
            <div key={t.key} data-testid={`tile-balances-${t.key}`} className="rounded-[16px] border border-[#E3E8EF] bg-white p-4 text-left">
              <TileBody tile={t} />
            </div>
          );
        }
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.pressed}
            onClick={() => onFilter(toggleBucket(filter, target))}
            data-testid={`tile-balances-${t.key}`}
            className={cn(
              "cursor-pointer rounded-[16px] bg-white p-4 text-left",
              FOCUS,
              t.pressed ? "border-2 border-[#F59E0B] shadow-[0_0_0_3px_#FEF3C7]" : "border border-[#E3E8EF]",
            )}
          >
            <TileBody tile={t} />
          </button>
        );
      })}
    </div>
  );
}

function TileBody({ tile: t }: { tile: BucketTile }) {
  return (
    <>
      <span className="flex items-center justify-between text-[12px] text-[#4B5563]">
        <span>{t.label}</span>
        <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: t.dot }} />
      </span>
      <span className="block text-[26px] font-bold leading-[1.2] text-[#1F2937]" data-testid={`tile-balances-${t.key}-value`}>
        {t.value}
      </span>
      <span className="block text-[12px] font-semibold" style={{ color: t.subColor }} data-testid={`tile-balances-${t.key}-sub`}>
        {t.sub}
      </span>
    </>
  );
}
