import { AppError } from '../../utils/error-handler';
import { isForeignKeyViolation } from '../../utils/pg-errors';
import { TRAVEL_IN_USE_CODE, type TravelChildren, type TravelTypeKind, type TravelUsageCounts } from '@shared/travel-data/travel-data.contract';
import { travelUsageRepository } from './travel-usage.repository';
import { EMPTY_USAGE, type InUseReport, type UsageLevel } from './travel-data.types';

export type TravelDeleteKind = UsageLevel | TravelTypeKind;

const LABELS: Record<TravelDeleteKind, string> = {
  country: 'country',
  destination: 'destination',
  resort: 'resort',
  hotel: 'hotel',
  'board-basis': 'board basis',
  'room-types': 'room type',
  'package-types': 'package type',
};

const isPlace = (kind: TravelDeleteKind): kind is UsageLevel =>
  kind === 'country' || kind === 'destination' || kind === 'resort' || kind === 'hotel';

function totalOf(usage: TravelUsageCounts): number {
  return usage.quotes + usage.bookings + usage.enquiries;
}

function childTotal(children: TravelChildren): number {
  return (children.destinations ?? 0) + (children.airports ?? 0) + (children.resorts ?? 0) + (children.hotels ?? 0);
}

/** A readable "why" such as "2 destinations, 1 airport and 3 quotes". */
export function describeInUse(report: InUseReport): string {
  const parts: string[] = [];
  const add = (n: number | undefined, one: string, many: string) => { if (n) parts.push(`${n} ${n === 1 ? one : many}`); };
  add(report.children.destinations, 'destination', 'destinations');
  add(report.children.airports, 'airport', 'airports');
  add(report.children.resorts, 'resort', 'resorts');
  add(report.children.hotels, 'hotel', 'hotels');
  add(report.hotelsTicking, 'hotel that offers it', 'hotels that offer it');
  add(report.usage.quotes, 'quote', 'quotes');
  add(report.usage.bookings, 'booking', 'bookings');
  add(report.usage.enquiries, 'enquiry', 'enquiries');
  if (parts.length === 0 && report.references) add(report.references, 'record that refers to it', 'records that refer to it');
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

function inUseError(kind: TravelDeleteKind, report: InUseReport): AppError {
  return new AppError(
    `This ${LABELS[kind]} can't be deleted because it is still in use (${describeInUse(report)}). Hide it instead.`,
    409,
    true,
    TRAVEL_IN_USE_CODE,
    {
      inUse: true,
      children: report.children,
      usage: report.usage,
      ...(report.hotelsTicking !== undefined ? { hotelsTicking: report.hotelsTicking } : {}),
      ...(report.references ? { references: report.references } : {}),
    },
  );
}

export const travelDeleteGuardService = {
  /**
   * What references this row, platform-wide (a delete is a Super Admin action and affects every agency).
   * Returns null when nothing does. The quote / booking / enquiry counts are for the message; whether the row is in
   * use is decided from the referencing tables directly, so a link row with no parent id still blocks.
   */
  async inUseReport(kind: TravelDeleteKind, id: string): Promise<InUseReport | null> {
    let usage: TravelUsageCounts;
    let children: TravelChildren = {};
    let hotelsTicking: number | undefined;
    if (isPlace(kind)) {
      usage = (await travelUsageRepository.placeUsage(kind, [id], null)).get(id) ?? { ...EMPTY_USAGE };
      children = await travelUsageRepository.children(kind, id);
    } else {
      usage = (await travelUsageRepository.typeUsage(kind, [id], null)).get(id) ?? { ...EMPTY_USAGE };
      if (kind === 'board-basis' || kind === 'room-types') {
        hotelsTicking = (await travelUsageRepository.hotelTicks(kind, [id])).get(id) ?? 0;
      }
    }
    const references = await travelUsageRepository.directReferences(kind, id);
    if (totalOf(usage) === 0 && childTotal(children) === 0 && !hotelsTicking && references === 0) return null;
    return {
      usage,
      children,
      ...(hotelsTicking !== undefined ? { hotelsTicking } : {}),
      ...(references > 0 && totalOf(usage) === 0 ? { references } : {}),
    };
  },

  /** Throws a 409 whose body carries {inUse, children, usage} when the row cannot be deleted. */
  async assertCanDelete(kind: TravelDeleteKind, id: string): Promise<void> {
    const report = await travelDeleteGuardService.inUseReport(kind, id);
    if (report) throw inUseError(kind, report);
  },

  /**
   * Checks the guard, then runs the delete. A row can still gain a reference between the check and the delete; the
   * database then refuses with a foreign-key violation, which is reported as the same 409 instead of a 500.
   */
  async guardedDelete(kind: TravelDeleteKind, id: string, remove: () => Promise<void>): Promise<void> {
    await travelDeleteGuardService.assertCanDelete(kind, id);
    try {
      await remove();
    } catch (err) {
      if (!isForeignKeyViolation(err)) throw err;
      const report = await travelDeleteGuardService.inUseReport(kind, id).catch(() => null);
      throw inUseError(kind, report ?? { usage: { ...EMPTY_USAGE }, children: {}, references: 1 });
    }
  },
};
