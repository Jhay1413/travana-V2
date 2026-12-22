import { boardBasisSettingsRepository } from './board-basis.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import { travelHiddenService } from '../../modules/travel-data/travel-hidden.service';
import type { BoardBasisWriteInput } from './board-basis.validator';

export const boardBasisSettingsService = {
  async findAll(query: Record<string, unknown>) {
    return boardBasisSettingsRepository.findAll(query);
  },

  async findById(id: string) {
    const row = await boardBasisSettingsRepository.findById(id);
    if (!row) throw new AppError('Board basis not found', 404);
    return row;
  },

  async create(data: BoardBasisWriteInput, opts: { quickAdd?: boolean } = {}) {
    if (opts.quickAdd) await travelHiddenService.assertNotHidden('board-basis', data.type);
    return boardBasisSettingsRepository.create(data);
  },

  async update(id: string, data: Partial<BoardBasisWriteInput>) {
    const row = await boardBasisSettingsRepository.update(id, data);
    if (!row) throw new AppError('Board basis not found', 404);
    return row;
  },

  /** Refused with a 409 while any hotel ticks it or any quote, booking or enquiry uses it. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('board-basis', id, () => boardBasisSettingsRepository.remove(id));
  },
};
