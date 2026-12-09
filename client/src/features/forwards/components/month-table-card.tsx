import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { ForwardsOverview } from "../types";
import { buildMonthTable } from "../lib/month-table";
import { CARD, FOCUS, TH } from "./styles";
import { OverviewGate } from "./overview-gate";

const CELL = "border-t border-social-border px-2 py-2.5";
const VS_COLOUR = { up: "font-semibold text-status-scheduled-fg", down: "font-semibold text-red-700", na: "font-semibold text-social-muted" } as const;

interface Props {
  data: ForwardsOverview | undefined;
  isError: boolean;
  error: unknown;
  selectedIndex: number;
  onSelect: (index: number) => void;
}

export function MonthTableCard({ data, isError, error, selectedIndex, onSelect }: Props) {
  return (
    <section aria-labelledby="forwards-table-title" className={`${CARD} min-w-[min(100%,560px)] flex-[1.4_1_560px]`} data-testid="forwards-month-table">
      <h2 id="forwards-table-title" className="text-[15px] font-semibold xl:text-[17px]">
        Month by month
      </h2>
      <OverviewGate
        data={data}
        isError={isError}
        error={error}
        testId="forwards-month-table-body"
        skeleton={
          <div className="mt-3 space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        }
      >
        {(o) => (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse">
              <caption className="sr-only">Forward commission by the month it is paid</caption>
              <thead>
                <tr className="text-left">
                  <th scope="col" className={TH}>Paid in</th>
                  <th scope="col" className={TH}>Departures covered</th>
                  <th scope="col" className={`${TH} text-right`}>Bookings</th>
                  <th scope="col" className={`${TH} text-right`}>Holiday value</th>
                  <th scope="col" className={`${TH} text-right`}>Commission</th>
                  <th scope="col" className={`${TH} text-right`}>vs last year</th>
                </tr>
              </thead>
              <tbody>
                {buildMonthTable(o.months, selectedIndex).map((r, i) => (
                  <tr
                    key={r.month}
                    className={cn("cursor-pointer", r.selected && "bg-amber-50 dark:bg-amber-950/30")}
                    onClick={(e) => {
                      // The button inside the month cell is the one interactive element; a click on it must not fire twice.
                      if (!(e.target as HTMLElement).closest("button")) onSelect(i);
                    }}
                    data-testid={`row-month-${r.month}`}
                  >
                    <th scope="row" className={`${CELL} text-left font-semibold`}>
                      <button
                        type="button"
                        onClick={() => onSelect(i)}
                        aria-pressed={r.selected}
                        className={cn("cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-inherit", FOCUS)}
                        data-testid={`button-month-${r.month}`}
                      >
                        {r.full}
                      </button>
                    </th>
                    <td className={`${CELL} text-social-muted`}>{r.window}</td>
                    <td className={`${CELL} text-right`}>{r.bookings}</td>
                    <td className={`${CELL} text-right`}>{r.sales}</td>
                    <td className={`${CELL} text-right font-semibold`}>{r.value}</td>
                    <td className={`${CELL} text-right`}>
                      <span className={VS_COLOUR[r.vsTone]} data-testid={`vs-month-${r.month}`}>
                        {r.vs}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </OverviewGate>
    </section>
  );
}
