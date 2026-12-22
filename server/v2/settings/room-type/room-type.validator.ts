import { z } from 'zod';
import { optionalText, requiredName, isActiveField, idParamsFor } from '../travel-validator.helpers';

const quickAddBody = z.object({ name: requiredName('Room type') }).strict();

const fullBody = z
  .object({
    name: requiredName('Room type'),
    code: z.string().max(20).nullable().optional(),
    description: optionalText(1000),
    is_active: isActiveField,
  })
  .strict();

export const createRoomTypeQuickAddValidator = z.object({ body: quickAddBody });
export const createRoomTypeValidator = z.object({ body: fullBody });
export const updateRoomTypeValidator = z.object({ params: idParamsFor('room type'), body: fullBody.partial() });
export const roomTypeIdValidator = z.object({ params: idParamsFor('room type') });

export type RoomTypeWriteInput = z.infer<typeof fullBody>;
