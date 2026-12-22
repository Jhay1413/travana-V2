import { z } from 'zod';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ?ids=a,b — fetch specific rows so a selected value can always be shown, even when it falls outside the current
 * search window or has since been hidden by the Super Admin. Anything that is not a uuid is dropped.
 */
export function parseIdsParam(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string' || raw === '') return undefined;
  const ids = raw.split(',').map((s) => s.trim()).filter((s) => UUID.test(s));
  return ids.length > 0 ? ids : undefined;
}

const limit = z.coerce.number().int().min(1).max(1000).optional();
const text = z.string().max(200).optional();

export const idsOnlyValidator = z.object({ query: z.object({ ids: z.string().max(5000).optional() }).passthrough() });

export const destinationsValidator = z.object({
  query: z.object({ ids: z.string().max(5000).optional(), countryId: text, search: text, limit }).passthrough(),
});

export const resortsValidator = z.object({
  query: z.object({ ids: z.string().max(5000).optional(), destinationId: text, countryId: text, search: text, limit }).passthrough(),
});

export const accommodationsValidator = z.object({
  query: z
    .object({ ids: z.string().max(5000).optional(), resortId: text, destinationId: text, countryId: text, search: text, limit })
    .passthrough(),
});
