import { destinationSettingsRepository } from './destination.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { emptyToNull } from '../travel-validator.helpers';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { DestinationWriteInput } from './destination.validator';

/** Splits the link list off the row columns and turns "" relation ids into null. */
export function splitDestinationInput<T extends Partial<DestinationWriteInput>>(data: T) {
  const { airport_ids, country_id, ...rest } = data;
  const columns = { ...rest, ...(country_id !== undefined ? { country_id: emptyToNull(country_id) } : {}) };
  return { columns, airportIds: airport_ids };
}

export const destinationSettingsService = {
  async list(query: Record<string, unknown>) {
    return destinationSettingsRepository.findAll(query);
  },

  async getById(id: string) {
    const row = await destinationSettingsRepository.findById(id);
    if (!row) throw new AppError('Destination not found', 404);
    return { ...row, airport_ids: await destinationSettingsRepository.airportIds(id) };
  },

  async assertAirportsExist(ids: string[] | undefined) {
    if (!ids || ids.length === 0) return;
    const unique = [...new Set(ids)];
    if ((await destinationSettingsRepository.countAirports(unique)) !== unique.length) {
      throw new AppError('One of the airports does not exist', 400);
    }
  },

  async create(data: DestinationWriteInput, opts: { quickAdd?: boolean } = {}) {
    const { columns, airportIds } = splitDestinationInput(data);
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('destination', data.name, columns.country_id);
    await destinationSettingsService.assertAirportsExist(airportIds);
    const row = await destinationSettingsRepository.create(columns, airportIds);
    return { ...row, airport_ids: await destinationSettingsRepository.airportIds(row.id) };
  },

  async update(id: string, data: Partial<DestinationWriteInput>) {
    const { columns, airportIds } = splitDestinationInput(data);
    await destinationSettingsService.assertAirportsExist(airportIds);
    const row = await destinationSettingsRepository.update(id, columns, airportIds);
    if (!row) throw new AppError('Destination not found', 404);
    return { ...row, airport_ids: await destinationSettingsRepository.airportIds(id) };
  },

  /** Refused with a 409 while resorts, quotes, bookings or enquiries still use the destination. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('destination', id, () => destinationSettingsRepository.remove(id));
  },
};
