import { roomTypeSettingsRepository } from './room-type.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { RoomTypeWriteInput } from './room-type.validator';

export const roomTypeSettingsService = {
  async findAll(query: Record<string, unknown>) {
    return roomTypeSettingsRepository.findAll(query);
  },

  async findById(id: string) {
    const row = await roomTypeSettingsRepository.findById(id);
    if (!row) throw new AppError('Room type not found', 404);
    return row;
  },

  async create(data: RoomTypeWriteInput, opts: { quickAdd?: boolean } = {}) {
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('room-types', data.name);
    return roomTypeSettingsRepository.create(data);
  },

  async update(id: string, data: Partial<RoomTypeWriteInput>) {
    const row = await roomTypeSettingsRepository.update(id, data);
    if (!row) throw new AppError('Room type not found', 404);
    return row;
  },

  /** Refused with a 409 while any hotel ticks it or any quote or booking names it (matched by name, ignoring case). */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('room-types', id, () => roomTypeSettingsRepository.remove(id));
  },
};
