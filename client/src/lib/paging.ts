/** "Showing 16 to 30 of 44", or "0 results". */
export function pageText(page: number, pageSize: number, total: number): string {
  if (total <= 0) return "0 results";
  const from = (page - 1) * pageSize + 1;
  return `Showing ${from} to ${Math.min(total, page * pageSize)} of ${total}`;
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** The page kept inside 1..last page. */
export function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), pageCount(total, pageSize));
}
