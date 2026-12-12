import { cn } from "@/lib/utils";
import { pageCount, pageText } from "@/lib/paging";

interface ListPagerProps {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  /** Test ids become `text-<prefix>-page`, `button-<prefix>-prev` and `button-<prefix>-next`. */
  testIdPrefix: string;
  /** Classes of the bar (default: a light rule above, small muted text). */
  className?: string;
  /** Classes of the Previous / Next buttons. */
  buttonClassName: string;
  /** Both buttons off, e.g. while the numbers on show belong to a list that is being replaced. */
  disabled?: boolean;
}

/** "Showing 1 to 25 of 54" with Previous / Next. Look comes from the caller; wording and behaviour are shared. */
export function ListPager({ page, pageSize, total, onPage, testIdPrefix, className, buttonClassName, disabled = false }: ListPagerProps) {
  const pages = pageCount(total, pageSize);
  return (
    <div className={cn("flex items-center justify-between gap-2.5", className)}>
      <span data-testid={`text-${testIdPrefix}-page`}>{pageText(page, pageSize, total)}</span>
      <span className="flex gap-1.5">
        <button type="button" className={buttonClassName} disabled={disabled || page <= 1} onClick={() => onPage(page - 1)} data-testid={`button-${testIdPrefix}-prev`}>
          Previous
        </button>
        <button type="button" className={buttonClassName} disabled={disabled || page >= pages} onClick={() => onPage(page + 1)} data-testid={`button-${testIdPrefix}-next`}>
          Next
        </button>
      </span>
    </div>
  );
}
