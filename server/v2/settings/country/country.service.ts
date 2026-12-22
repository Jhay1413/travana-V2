import { countrySettingsRepository } from './country.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { CountryWriteInput } from './country.validator';

export const countrySettingsService = {
  async findAll(query: Record<string, unknown>) {
    return countrySettingsRepository.findAll(query);
  },

  async findById(id: string) {
    const row = await countrySettingsRepository.findById(id);
    if (!row) throw new AppError('Country not found', 404);
    return row;
  },

  async create(data: CountryWriteInput, opts: { quickAdd?: boolean } = {}) {
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('country', data.country_name);
    return countrySettingsRepository.create(data);
  },

  async update(id: string, data: Partial<CountryWriteInput>) {
    const row = await countrySettingsRepository.update(id, data);
    if (!row) throw new AppError('Country not found', 404);
    return row;
  },

  /** Refused with a 409 while destinations, airports, quotes, bookings or enquiries still use the country. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('country', id, () => countrySettingsRepository.remove(id));
  },
};
