import { cn } from "@/lib/utils";
import { pageCount, pageText } from "../lib/trip-summary";
import { OUTLINE_BUTTON } from "./styles";

interface PagerProps {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}

const PAGE_BUTTON = cn(OUTLINE_BUTTON, "min-h-9 rounded-[10px] px-3");

/** "Showing 1 to 15 of 54" with Previous / Next, shared by the table and the cards. */
export function Pager({ page, pageSize, total, onPage }: PagerProps) {
  const pages = pageCount(total, pageSize);
  return (
    <div className="flex items-center justify-between gap-2.5 border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]">
      <span data-testid="text-trip-page">{pageText(page, pageSize, total)}</span>
      <span className="flex gap-1.5">
        <button type="button" className={PAGE_BUTTON} disabled={page <= 1} onClick={() => onPage(page - 1)} data-testid="button-trip-prev">
          Previous
        </button>
        <button type="button" className={PAGE_BUTTON} disabled={page >= pages} onClick={() => onPage(page + 1)} data-testid="button-trip-next">
          Next
        </button>
      </span>
    </div>
  );
}
