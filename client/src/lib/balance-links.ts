// Links to the Balances page. Dependency-free on purpose, so any feature can use them without importing another feature.

export const BALANCES_PATH = "/agency/balances";

/** The Balances page, carrying the dashboard's selected shop when there is one. */
export function balancesHref(branchId?: string): string {
  return branchId ? `${BALANCES_PATH}?branchId=${branchId}` : BALANCES_PATH;
}

/** The link that opens a booking's drawer on the Balances page. */
export function balanceDrawerHref(bookingId: string): string {
  return `${BALANCES_PATH}?booking=${encodeURIComponent(bookingId)}`;
}
