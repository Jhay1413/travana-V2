import { accommodationSettingsRepository } from './accommodation.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { emptyToNull } from '../travel-validator.helpers';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { AccommodationWriteInput } from './accommodation.validator';

/** Splits the link lists off the row columns and turns "" relation ids into null. */
export function splitAccommodationInput<T extends Partial<AccommodationWriteInput>>(data: T) {
  const { board_basis_ids, room_type_ids, resorts_id, type_id, ...rest } = data;
  const columns = {
    ...rest,
    ...(resorts_id !== undefined ? { resorts_id: emptyToNull(resorts_id) } : {}),
    ...(type_id !== undefined ? { type_id: emptyToNull(type_id) } : {}),
  };
  return { columns, links: { boardBasisIds: board_basis_ids, roomTypeIds: room_type_ids } };
}

async function withLinks<T extends { id: string }>(row: T) {
  const [board_basis_ids, room_type_ids] = await Promise.all([
    accommodationSettingsRepository.boardBasisIds(row.id),
    accommodationSettingsRepository.roomTypeIds(row.id),
  ]);
  return { ...row, board_basis_ids, room_type_ids };
}

async function assertLinksExist(links: { boardBasisIds?: string[]; roomTypeIds?: string[] }) {
  const boards = [...new Set(links.boardBasisIds ?? [])];
  const rooms = [...new Set(links.roomTypeIds ?? [])];
  if (boards.length > 0 && (await accommodationSettingsRepository.countBoardBasis(boards)) !== boards.length) {
    throw new AppError('One of the board bases does not exist', 400);
  }
  if (rooms.length > 0 && (await accommodationSettingsRepository.countRoomTypes(rooms)) !== rooms.length) {
    throw new AppError('One of the room types does not exist', 400);
  }
}

export const accommodationSettingsService = {
  async findAll(query: Record<string, unknown>) {
    return accommodationSettingsRepository.findAll(query);
  },

  async findById(id: string) {
    const row = await accommodationSettingsRepository.findById(id);
    if (!row) throw new AppError('Accommodation not found', 404);
    return withLinks(row);
  },

  async create(data: AccommodationWriteInput, opts: { quickAdd?: boolean } = {}) {
    const { columns, links } = splitAccommodationInput(data);
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('hotel', data.name, columns.resorts_id);
    await assertLinksExist(links);
    const row = await accommodationSettingsRepository.create(columns, links);
    return withLinks(row);
  },

  async update(id: string, data: Partial<AccommodationWriteInput>) {
    const { columns, links } = splitAccommodationInput(data);
    await assertLinksExist(links);
    const row = await accommodationSettingsRepository.update(id, columns, links);
    if (!row) throw new AppError('Accommodation not found', 404);
    return withLinks(row);
  },

  /** Refused with a 409 while quotes, bookings or enquiries still use the hotel. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('hotel', id, () => accommodationSettingsRepository.remove(id));
  },
};
