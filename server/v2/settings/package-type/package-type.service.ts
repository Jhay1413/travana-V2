import { packageTypeSettingsRepository } from './package-type.repository';
import { AppError } from '../../utils/error-handler';
import { travelDeleteGuardService } from '../../modules/travel-data/travel-delete-guard.service';
import type { PackageTypeWriteInput } from './package-type.validator';

export const packageTypeSettingsService = {
  async findAll(query: Record<string, unknown>) {
    return packageTypeSettingsRepository.findAll(query);
  },

  async findById(id: string) {
    const row = await packageTypeSettingsRepository.findById(id);
    if (!row) throw new AppError('Package type not found', 404);
    return row;
  },

  /** The package type with this name, or null (callers decide whether a missing one is an error). */
  async findByName(name: string) {
    return packageTypeSettingsRepository.findByName(name);
  },

  async create(data: PackageTypeWriteInput) {
    return packageTypeSettingsRepository.create(data);
  },

  async update(id: string, data: Partial<PackageTypeWriteInput>) {
    const row = await packageTypeSettingsRepository.update(id, data);
    if (!row) throw new AppError('Package type not found', 404);
    return row;
  },

  /** Refused with a 409 while any quote, booking or enquiry uses the package type. */
  async remove(id: string) {
    await travelDeleteGuardService.guardedDelete('package-types', id, () => packageTypeSettingsRepository.remove(id));
  },
};
