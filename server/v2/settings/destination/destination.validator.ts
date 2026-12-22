import { z } from 'zod';
import { optionalId, requiredName, isActiveField, idParamsFor, uuidList } from '../travel-validator.helpers';

const quickAddBody = z
  .object({
    name: requiredName('Destination name'),
    type: z.string().max(100).nullable().optional(),
    country_id: optionalId('country'),
  })
  .strict();

const fullBody = z
  .object({
    name: requiredName('Destination name'),
    type: z.string().max(100).nullable().optional(),
    country_id: optionalId('country'),
    is_active: isActiveField,
    airport_ids: uuidList('airport id').optional(),
  })
  .strict();

export const createDestinationQuickAddValidator = z.object({ body: quickAddBody });
export const createDestinationValidator = z.object({ body: fullBody });
export const updateDestinationValidator = z.object({ params: idParamsFor('destination'), body: fullBody.partial() });
export const destinationIdValidator = z.object({ params: idParamsFor('destination') });

export type DestinationWriteInput = z.infer<typeof fullBody>;
