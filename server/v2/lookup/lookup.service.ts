import { lookupRepository } from './lookup.repository';

export const lookupService = {
  async getCountries(opts: { ids?: string[] } = {}) {
    return lookupRepository.getCountries(opts);
  },

  async getDestinations(opts: { countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    return lookupRepository.getDestinations(opts);
  },

  async getResorts(opts: { destinationId?: string; countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    return lookupRepository.getResorts(opts);
  },

  async getAccommodations(opts: { resortId?: string; destinationId?: string; countryId?: string; search?: string; limit?: number; ids?: string[] }) {
    return lookupRepository.getAccommodations(opts);
  },

  async getBoardBasis(opts: { ids?: string[] } = {}) {
    return lookupRepository.getBoardBasis(opts);
  },

  async getParks(parkId?: string) {
    return lookupRepository.getParks(parkId);
  },

  async getLodges(parkId?: string) {
    return lookupRepository.getLodges(parkId);
  },

  async getPackageTypes(opts: { ids?: string[] } = {}) {
    return lookupRepository.getPackageTypes(opts);
  },

  async getAccommodationTypes() {
    return lookupRepository.getAccommodationTypes();
  },

  async getCottages() {
    return lookupRepository.getCottages();
  },

  async getRoomTypes(opts: { ids?: string[] } = {}) {
    return lookupRepository.getRoomTypes(opts);
  },

  async getAccommodationImages(accommodationId: string) {
    return lookupRepository.getAccommodationImages(accommodationId);
  },

  async getLodgeImages(lodgeId: string) {
    return lookupRepository.getLodgeImages(lodgeId);
  },

  async getCruiseLines() {
    return lookupRepository.getCruiseLines();
  },

  async getShips(cruiseLineId?: string) {
    return lookupRepository.getShips(cruiseLineId);
  },

  async getCruiseItineraries(shipId: string) {
    return lookupRepository.getCruiseItineraries(shipId);
  },
};
