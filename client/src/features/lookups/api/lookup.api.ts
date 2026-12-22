import axios from "@/api/client/axios-client";

export interface LookupCountry {
  id: string;
  country_name: string;
  country_code: string | null;
}

export interface LookupDestination {
  id: string;
  name: string;
  type: string | null;
  country_id: string | null;
}

export interface LookupResort {
  id: string;
  name: string;
  destination_id: string | null;
  destination_name: string | null;
  country_id: string | null;
}

export interface LookupAccommodation {
  id: string;
  type_id: string | null;
  name: string;
  resorts_id: string | null;
  resort_name: string | null;
  description: string | null;
  destination_id: string | null;
  destination_name: string | null;
  country_id: string | null;
}

export interface LookupBoardBasis {
  id: string;
  type: string;
}

export interface LookupPark {
  id: string;
  name: string | null;
  location: string | null;
  city: string | null;
  county: string | null;
  code: string | null;
}

export interface LookupLodge {
  id: string;
  park_id: string | null;
  lodge_name: string | null;
  lodge_code: string | null;
  adults: number | null;
  children: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  pets: number | null;
  sleeps: number | null;
}

export interface LookupCottage {
  id: string;
  cottage_name: string | null;
  location: string | null;
  cottage_code: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sleeps: number | null;
  pets: number | null;
}

export interface LookupAccommodationType {
  id: string;
  type: string | null;
}

export interface LookupPackageType {
  id: string;
  name: string;
}

export interface LookupRoomType {
  id: string;
  name: string | null;
}

export interface LookupCruiseLine {
  id: string;
  name: string | null;
}

export interface LookupCruiseShip {
  id: string;
  name: string | null;
  cruise_line_id: string | null;
}

export interface LookupCruiseItinerary {
  id: string;
  ship_id: string | null;
  itenary: string | null;
  departure_port: string;
  date: string;
}

export interface AccommodationImage {
  id: string;
  accommodation_id: string;
  image_url: string;
  isPrimary: boolean | null;
}

export interface LodgeImage {
  id: string;
  lodge_id: string;
  image_url: string;
  isPrimary: boolean | null;
}

function idsParams(ids?: string[]): Record<string, string> {
  return ids?.length ? { ids: ids.join(",") } : {};
}

export const lookupApi = {
  // `ids` returns exactly those rows, hidden or not, so a value already saved on a record still shows.
  getPackageTypes: async (ids?: string[]): Promise<LookupPackageType[]> => {
    const { data } = await axios.get<LookupPackageType[]>("/api/v2/lookup/package-types", { params: idsParams(ids) });
    return data;
  },
  getCountries: async (ids?: string[]): Promise<LookupCountry[]> => {
    const { data } = await axios.get<LookupCountry[]>("/api/v2/lookup/countries", { params: idsParams(ids) });
    return data;
  },
  getDestinations: async (countryId?: string, search?: string, limit?: number, ids?: string[]): Promise<LookupDestination[]> => {
    const params: Record<string, any> = {};
    if (ids?.length) params.ids = ids.join(",");
    if (countryId) params.countryId = countryId;
    if (search) params.search = search;
    if (limit) params.limit = limit;
    const { data } = await axios.get<LookupDestination[]>("/api/v2/lookup/destinations", { params });
    return data;
  },
  getResorts: async (destinationId?: string, countryId?: string, search?: string, limit?: number, ids?: string[]): Promise<LookupResort[]> => {
    const params: Record<string, any> = {};
    if (ids?.length) params.ids = ids.join(",");
    if (destinationId) params.destinationId = destinationId;
    if (countryId) params.countryId = countryId;
    if (search) params.search = search;
    if (limit) params.limit = limit;
    const { data } = await axios.get<LookupResort[]>("/api/v2/lookup/resorts", { params });
    return data;
  },
  getAccommodations: async (resortId?: string, destinationId?: string, countryId?: string, search?: string, limit?: number, ids?: string[]): Promise<LookupAccommodation[]> => {
    const params: Record<string, any> = {};
    if (ids?.length) params.ids = ids.join(",");
    if (resortId) params.resortId = resortId;
    if (destinationId) params.destinationId = destinationId;
    if (countryId) params.countryId = countryId;
    if (search) params.search = search;
    if (limit) params.limit = limit;
    const { data } = await axios.get<LookupAccommodation[]>("/api/v2/lookup/accommodations", { params });
    return data;
  },
  getBoardBasis: async (ids?: string[]): Promise<LookupBoardBasis[]> => {
    const { data } = await axios.get<LookupBoardBasis[]>("/api/v2/lookup/board-basis", { params: idsParams(ids) });
    return data;
  },
  getParks: async (parkId?: string): Promise<LookupPark[]> => {
    const { data } = await axios.get<LookupPark[]>("/api/v2/lookup/parks", { params: parkId ? { parkId } : {} });
    return data;
  },
  getLodges: async (parkId?: string): Promise<LookupLodge[]> => {
    const { data } = await axios.get<LookupLodge[]>("/api/v2/lookup/lodges", { params: parkId ? { parkId } : {} });
    return data;
  },
  getCottages: async (): Promise<LookupCottage[]> => {
    const { data } = await axios.get<LookupCottage[]>("/api/v2/lookup/cottages");
    return data;
  },
  getAccommodationTypes: async (): Promise<LookupAccommodationType[]> => {
    const { data } = await axios.get<LookupAccommodationType[]>("/api/v2/lookup/accommodation-types");
    return data;
  },
  getRoomTypes: async (ids?: string[]): Promise<LookupRoomType[]> => {
    const { data } = await axios.get<LookupRoomType[]>("/api/v2/lookup/room-types", { params: idsParams(ids) });
    return data;
  },
  getAccommodationImages: async (accommodationId?: string): Promise<AccommodationImage[]> => {
    if (!accommodationId) return [];
    const { data } = await axios.get<AccommodationImage[]>("/api/v2/lookup/accommodation-images", { params: { accommodationId } });
    return data;
  },
  getLodgeImages: async (lodgeId?: string): Promise<LodgeImage[]> => {
    if (!lodgeId) return [];
    const { data } = await axios.get<LodgeImage[]>("/api/v2/lookup/lodge-images", { params: { lodgeId } });
    return data;
  },
  getCruiseLines: async (): Promise<LookupCruiseLine[]> => {
    const { data } = await axios.get<LookupCruiseLine[]>("/api/v2/lookup/cruise-lines");
    return data;
  },
  getShips: async (cruiseLineId?: string): Promise<LookupCruiseShip[]> => {
    const { data } = await axios.get<LookupCruiseShip[]>("/api/v2/lookup/ships", { params: cruiseLineId ? { cruiseLineId } : {} });
    return data;
  },
  getCruiseItineraries: async (shipId?: string): Promise<LookupCruiseItinerary[]> => {
    if (!shipId) return [];
    const { data } = await axios.get<LookupCruiseItinerary[]>("/api/v2/lookup/cruise-itineraries", { params: { shipId } });
    return data;
  },
};
