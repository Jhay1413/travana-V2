import { z } from 'zod';
import { optionalId, requiredName, isActiveField, idParamsFor } from '../travel-validator.helpers';

const quickAddBody = z
  .object({
    name: requiredName('Resort name'),
    destination_id: optionalId('destination'),
  })
  .strict();

const fullBody = z
  .object({
    name: requiredName('Resort name'),
    destination_id: optionalId('destination'),
    transfer_minutes: z.number().int().min(0).max(1440).nullable().optional(),
    is_active: isActiveField,
  })
  .strict();

export const createResortQuickAddValidator = z.object({ body: quickAddBody });
export const createResortValidator = z.object({ body: fullBody });
export const updateResortValidator = z.object({ params: idParamsFor('resort'), body: fullBody.partial() });
export const resortIdValidator = z.object({ params: idParamsFor('resort') });

export type ResortWriteInput = z.infer<typeof fullBody>;
