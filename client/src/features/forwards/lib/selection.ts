import type { ForwardMonthRow } from "../types";

/** Index of the selected month: the chosen key if it is still listed, else next month (index 1), else the first. */
export function resolveSelectedIndex(months: ForwardMonthRow[], selectedKey: string | null): number {
  if (months.length === 0) return 0;
  const found = selectedKey === null ? -1 : months.findIndex((m) => m.month === selectedKey);
  if (found >= 0) return found;
  return months.length >= 2 ? 1 : 0;
}
