import { resortSettingsRepository } from './resort.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { emptyToNull } from '../travel-validator.helpers';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { ResortWriteInput } from './resort.validator';

/** "" relation ids mean "no destination". */
export function normaliseResortInput<T extends Partial<ResortWriteInput>>(data: T) {
  const { destination_id, ...rest } = data;
  return { ...rest, ...(destination_id !== undefined ? { destination_id: emptyToNull(destination_id) } : {}) };
}

export const resortSettingsService = {
  async list(query: Record<string, unknown>) { return resortSettingsRepository.findAll(query); },
  async getById(id: string) {
    const row = await resortSettingsRepository.findById(id);
    if (!row) throw new AppError('Resort not found', 404);
    return row;
  },
  async create(data: ResortWriteInput, opts: { quickAdd?: boolean } = {}) {
    const input = normaliseResortInput(data);
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('resort', data.name, input.destination_id);
    return resortSettingsRepository.create(input);
  },
  async update(id: string, data: Partial<ResortWriteInput>) {
    const row = await resortSettingsRepository.update(id, normaliseResortInput(data));
    if (!row) throw new AppError('Resort not found', 404);
    return row;
  },
  /** Refused with a 409 while hotels, quotes, bookings or enquiries still use the resort. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('resort', id, () => resortSettingsRepository.remove(id));
  },
};
