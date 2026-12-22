import { z } from 'zod';
import { optionalText, requiredName, isActiveField, idParamsFor } from '../travel-validator.helpers';

const quickAddBody = z
  .object({
    country_name: requiredName('Country name'),
    country_code: z.string().max(10).nullable().optional(),
  })
  .strict();

const fullBody = z
  .object({
    country_name: requiredName('Country name'),
    country_code: z.string().max(10).nullable().optional(),
    currency: z.string().max(10).nullable().optional(),
    passport_rule: optionalText(2000),
    is_active: isActiveField,
  })
  .strict();

export const createCountryQuickAddValidator = z.object({ body: quickAddBody });
export const createCountryValidator = z.object({ body: fullBody });
export const updateCountryValidator = z.object({ params: idParamsFor('country'), body: fullBody.partial() });
export const countryIdValidator = z.object({ params: idParamsFor('country') });

export type CountryWriteInput = z.infer<typeof fullBody>;
