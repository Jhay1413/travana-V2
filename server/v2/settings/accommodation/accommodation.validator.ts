import { z } from 'zod';
import { optionalId, optionalText, requiredName, isActiveField, idParamsFor, uuidList } from '../travel-validator.helpers';

const quickAddBody = z
  .object({
    name: requiredName('Accommodation name'),
    resorts_id: optionalId('resort'),
    type_id: optionalId('accommodation type'),
    description: optionalText(5000),
  })
  .strict();

const fullBody = z
  .object({
    name: requiredName('Accommodation name'),
    resorts_id: optionalId('resort'),
    type_id: optionalId('accommodation type'),
    description: optionalText(5000),
    star_rating: z.number().int().min(1, 'Stars are 1 to 5').max(5, 'Stars are 1 to 5').nullable().optional(),
    is_active: isActiveField,
    board_basis_ids: uuidList('board basis id').optional(),
    room_type_ids: uuidList('room type id').optional(),
  })
  .strict();

export const createAccommodationQuickAddValidator = z.object({ body: quickAddBody });
export const createAccommodationValidator = z.object({ body: fullBody });
export const updateAccommodationValidator = z.object({ params: idParamsFor('accommodation'), body: fullBody.partial() });
export const accommodationIdValidator = z.object({ params: idParamsFor('accommodation') });

export type AccommodationWriteInput = z.infer<typeof fullBody>;
