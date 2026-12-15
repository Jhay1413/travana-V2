import { z } from 'zod';
import { CATALOGUE_SLUGS } from './catalogue-registry';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates must look like 2026-12-31');

export const listChangesValidator = z.object({
  query: z.object({
    tableKey: z.enum(CATALOGUE_SLUGS).optional(),
    action: z.enum(['create', 'update', 'delete']).optional(),
    orgId: z.string().uuid('Invalid agency').optional(),
    dateFrom: ymd.optional(),
    dateTo: ymd.optional(),
    search: z.string().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }),
});

export const stampsValidator = z.object({
  query: z.object({
    tableKey: z.enum(CATALOGUE_SLUGS),
    // Comma-separated row ids of the page being shown (25 rows by default, 100 at most).
    ids: z.string().min(1).max(4000),
  }),
});
