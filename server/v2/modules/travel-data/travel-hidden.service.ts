import { AppError } from '../../utils/error-handler';
import { TRAVEL_HIDDEN_CODE } from '@shared/travel-data/travel-data.contract';
import { travelHiddenRepository, type HiddenCheckKind } from './travel-hidden.repository';

export const travelHiddenService = {
  /**
   * Quick-add guard. When the typed name matches only items the Super Admin hid (or items under a hidden country,
   * destination or resort), nothing may be created: a duplicate would defeat the hide. The caller gets a 409 with
   * code TRAVEL_HIDDEN and leaves the field blank. A match with a visible item keeps today's behaviour.
   */
  async assertNotHidden(kind: HiddenCheckKind, name: string, parentId?: string | null): Promise<void> {
    const matches = await travelHiddenRepository.matchVisibility(kind, name, parentId || null);
    if (matches.length === 0 || matches.some((visible) => visible)) return;
    throw new AppError(`${name.trim()} is hidden by Super Admin and can't be used`, 409, true, TRAVEL_HIDDEN_CODE);
  },
};
