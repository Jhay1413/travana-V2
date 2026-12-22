import type {
  AccommodationWritePayload,
  CountryWritePayload,
  DestinationWritePayload,
  ResortWritePayload,
} from "@shared/travel-data/travel-data.contract";
import type { PlaceForm, TravelCountryRow, TravelDestinationNode, TravelHotelRow, TravelPlaceLevel, TravelResortRow } from "../types";
import { emptyPlaceForm, parseTransferMinutes } from "./travel-data";

export function countryForm(c: TravelCountryRow): PlaceForm {
  return { ...emptyPlaceForm(), name: c.name, code: c.code ?? "", currency: c.currency ?? "", passportRule: c.passportRule ?? "", isActive: c.isActive };
}

export function destinationForm(d: TravelDestinationNode): PlaceForm {
  return { ...emptyPlaceForm(), name: d.name, type: d.type ?? "", airportIds: d.airports.map((a) => a.id), isActive: d.isActive };
}

export function resortForm(r: TravelResortRow): PlaceForm {
  return { ...emptyPlaceForm(), name: r.name, transferMinutes: r.transferMinutes == null ? "" : String(r.transferMinutes), isActive: r.isActive };
}

export function hotelForm(h: TravelHotelRow): PlaceForm {
  return {
    ...emptyPlaceForm(),
    name: h.name,
    stars: h.starRating ?? 0,
    boardBasisIds: [...h.boardBasisIds],
    roomTypeIds: [...h.roomTypeIds],
    isActive: h.isActive,
  };
}

function textOrNull(text: string): string | null {
  const t = text.trim();
  return t === "" ? null : t;
}

export type PlacePayload =
  | { level: "country"; body: CountryWritePayload }
  | { level: "destination"; body: DestinationWritePayload }
  | { level: "resort"; body: ResortWritePayload }
  | { level: "hotel"; body: AccommodationWritePayload };

export type PlacePayloadResult = { ok: true; payload: PlacePayload } | { ok: false; error: string };

/**
 * The create / update body for the form. `parentId` is the destination's country, the resort's destination or the
 * hotel's resort (ignored for a country). Fails with a message the editor shows under the form.
 */
export function placePayload(level: TravelPlaceLevel, form: PlaceForm, parentId: string | null): PlacePayloadResult {
  const name = form.name.trim();
  if (!name) return { ok: false, error: "Give it a name." };
  switch (level) {
    case "country":
      return {
        ok: true,
        payload: {
          level,
          body: {
            country_name: name,
            country_code: textOrNull(form.code)?.toUpperCase() ?? null,
            currency: textOrNull(form.currency),
            passport_rule: textOrNull(form.passportRule),
            is_active: form.isActive,
          },
        },
      };
    case "destination":
      return {
        ok: true,
        payload: {
          level,
          body: { name, type: textOrNull(form.type), country_id: parentId, airport_ids: [...form.airportIds], is_active: form.isActive },
        },
      };
    case "resort": {
      const minutes = parseTransferMinutes(form.transferMinutes);
      if (minutes === undefined) return { ok: false, error: "Transfer time is a whole number of minutes, 0 to 1440." };
      return { ok: true, payload: { level, body: { name, destination_id: parentId, transfer_minutes: minutes, is_active: form.isActive } } };
    }
    case "hotel":
      return {
        ok: true,
        payload: {
          level,
          body: {
            name,
            resorts_id: parentId,
            star_rating: form.stars > 0 ? form.stars : null,
            board_basis_ids: [...form.boardBasisIds],
            room_type_ids: [...form.roomTypeIds],
            is_active: form.isActive,
          },
        },
      };
  }
}
