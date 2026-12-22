import { z } from 'zod';
import { optionalText, requiredName, isActiveField, idParamsFor } from '../travel-validator.helpers';

const quickAddBody = z.object({ type: requiredName('Board type') }).strict();

const fullBody = z
  .object({
    type: requiredName('Board type'),
    code: z.string().max(20).nullable().optional(),
    description: optionalText(1000),
    is_active: isActiveField,
  })
  .strict();

export const createBoardBasisQuickAddValidator = z.object({ body: quickAddBody });
export const createBoardBasisValidator = z.object({ body: fullBody });
export const updateBoardBasisValidator = z.object({ params: idParamsFor('board basis'), body: fullBody.partial() });
export const boardBasisIdValidator = z.object({ params: idParamsFor('board basis') });

export type BoardBasisWriteInput = z.infer<typeof fullBody>;
