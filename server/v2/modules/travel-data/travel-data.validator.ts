import { z } from 'zod';
import { TRAVEL_HOTEL_FILTERS, TRAVEL_TYPE_KINDS, TRAVEL_USAGE_LEVELS, type TravelHotelFilter, type TravelTypeKind, type TravelUsageLevel } from '@shared/travel-data/travel-data.contract';

const uuid = (label: string) => z.string().uuid(`Invalid ${label}`);
const paging = {
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
};
const searchText = z.string().trim().max(100).optional();

export const placesValidator = z.object({ query: z.object({ countryId: uuid('country id') }) });

export const resortHotelsValidator = z.object({
  params: z.object({ id: uuid('resort id') }),
  query: z.object({ search: searchText, ...paging }),
});

export const hotelsValidator = z.object({
  query: z.object({
    filter: z.enum(TRAVEL_HOTEL_FILTERS as readonly [TravelHotelFilter, ...TravelHotelFilter[]]).optional(),
    search: searchText,
    countryId: uuid('country id').optional(),
    ...paging,
  }),
});

export const searchValidator = z.object({ query: z.object({ q: z.string().trim().min(2, 'Type at least 2 letters').max(100) }) });

export const typesValidator = z.object({
  params: z.object({ kind: z.enum(TRAVEL_TYPE_KINDS as readonly [TravelTypeKind, ...TravelTypeKind[]]) }),
});

export const usageValidator = z.object({
  params: z.object({
    level: z.enum(TRAVEL_USAGE_LEVELS as readonly [TravelUsageLevel, ...TravelUsageLevel[]]),
    id: uuid('id'),
  }),
});

export const importValidator = z.object({
  body: z.object({ csv: z.string().min(1, 'The CSV is empty').max(8_000_000, 'The CSV is too large'), commit: z.boolean() }).strict(),
});
