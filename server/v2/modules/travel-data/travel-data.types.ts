import type { TravelChildren, TravelTypeKind, TravelUsageCounts, TravelUsageScope } from '@shared/travel-data/travel-data.contract';

/**
 * Who is looking. An agency viewer (including an impersonating platform admin) only ever counts its own agency's
 * quotes, bookings and enquiries; a platform admin outside any agency sees platform totals.
 */
export interface TravelViewer {
  /** Agency id to count within, or null for platform totals. */
  orgId: string | null;
  isPlatform: boolean;
}

export function viewerScope(viewer: TravelViewer): TravelUsageScope {
  return viewer.orgId ? 'agency' : 'platform';
}

export const EMPTY_USAGE: TravelUsageCounts = { quotes: 0, bookings: 0, enquiries: 0 };

export type UsageLevel = 'country' | 'destination' | 'resort' | 'hotel';

export interface InUseReport {
  usage: TravelUsageCounts;
  children: TravelChildren;
  hotelsTicking?: number;
  /** Raw referencing rows (platform-wide), including link rows whose quote / booking / enquiry id is missing. */
  references?: number;
}

export type TypeTable = TravelTypeKind;
