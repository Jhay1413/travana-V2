import { z } from 'zod';
import { optionalText, requiredName, isActiveField, idParamsFor } from '../travel-validator.helpers';

const fullBody = z
  .object({
    name: requiredName('Package type name'),
    code: z.string().max(20).nullable().optional(),
    description: optionalText(1000),
    is_active: isActiveField,
  })
  .strict();

// Package types have no everyday quick-add: only the Super Admin creates one.
export const createPackageTypeValidator = z.object({ body: fullBody });
export const updatePackageTypeValidator = z.object({ params: idParamsFor('package type'), body: fullBody.partial() });
export const packageTypeIdValidator = z.object({ params: idParamsFor('package type') });

export type PackageTypeWriteInput = z.infer<typeof fullBody>;
