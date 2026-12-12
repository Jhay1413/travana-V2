import { ListPager } from "@/components/shared/list-pager";
import { cn } from "@/lib/utils";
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
  return (
    <ListPager
      page={page}
      pageSize={pageSize}
      total={total}
      onPage={onPage}
      testIdPrefix="trip"
      className="border-t border-[#EEF1F5] px-3.5 py-2.5 text-[13px] text-[#4B5563]"
      buttonClassName={PAGE_BUTTON}
    />
  );
}
