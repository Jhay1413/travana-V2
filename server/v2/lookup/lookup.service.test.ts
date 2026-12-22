import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./lookup.repository', () => ({
  lookupRepository: {
    getCountries: vi.fn(), getBoardBasis: vi.fn(), getPackageTypes: vi.fn(), getRoomTypes: vi.fn(), getDestinations: vi.fn(),
  },
}));

import { lookupRepository } from './lookup.repository';
import { lookupService } from './lookup.service';

beforeEach(() => vi.clearAllMocks());

describe('lookupService passes the ids option through', () => {
  it('to the four simple pickers', async () => {
    const opts = { ids: ['a'] };
    await lookupService.getCountries(opts);
    await lookupService.getBoardBasis(opts);
    await lookupService.getPackageTypes(opts);
    await lookupService.getRoomTypes(opts);
    expect(lookupRepository.getCountries).toHaveBeenCalledWith(opts);
    expect(lookupRepository.getBoardBasis).toHaveBeenCalledWith(opts);
    expect(lookupRepository.getPackageTypes).toHaveBeenCalledWith(opts);
    expect(lookupRepository.getRoomTypes).toHaveBeenCalledWith(opts);
  });

  it('defaults to no options', async () => {
    await lookupService.getCountries();
    expect(lookupRepository.getCountries).toHaveBeenCalledWith({});
  });
});
