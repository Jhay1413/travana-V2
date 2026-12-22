import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./travel-hidden.repository', () => ({
  travelHiddenRepository: { matchVisibility: vi.fn() },
}));

import { travelHiddenRepository } from './travel-hidden.repository';
import { travelHiddenService } from './travel-hidden.service';

const match = vi.mocked(travelHiddenRepository.matchVisibility);

beforeEach(() => vi.resetAllMocks());

describe('travelHiddenService.assertNotHidden', () => {
  it('lets a brand-new name through', async () => {
    match.mockResolvedValue([]);
    await expect(travelHiddenService.assertNotHidden('country', 'Atlantis')).resolves.toBeUndefined();
  });

  it('keeps today\'s behaviour when a visible item has the name', async () => {
    match.mockResolvedValue([true]);
    await expect(travelHiddenService.assertNotHidden('resort', 'Calpe', 'd1')).resolves.toBeUndefined();
    expect(match).toHaveBeenCalledWith('resort', 'Calpe', 'd1');
  });

  it('a hidden duplicate beside a visible one is not a block', async () => {
    match.mockResolvedValue([false, true]);
    await expect(travelHiddenService.assertNotHidden('hotel', 'Sol', 'r1')).resolves.toBeUndefined();
  });

  it('throws 409 TRAVEL_HIDDEN when the only matches are hidden (or under a hidden ancestor)', async () => {
    match.mockResolvedValue([false]);
    await expect(travelHiddenService.assertNotHidden('destination', '  Costa  ', 'c1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'TRAVEL_HIDDEN',
      message: "Costa is hidden by Super Admin and can't be used",
    });
  });

  it('passes a missing parent as null', async () => {
    match.mockResolvedValue([]);
    await travelHiddenService.assertNotHidden('room-types', 'Double');
    expect(match).toHaveBeenCalledWith('room-types', 'Double', null);
  });
});
