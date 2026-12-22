import { useResortHotels, useTravelPlaces } from "../api/use-travel-data";
import { countryForm, destinationForm, hotelForm, resortForm } from "../lib/place-forms";
import { LEVEL_NAMES, PLACE_LEVELS, emptyPlaceForm, knownInUse, missingDetails, placeUsageText } from "../lib/travel-data";
import type {
  EditorModel,
  PlaceForm,
  PlaceSelection,
  TravelCountryRow,
  TravelDestinationNode,
  TravelHotelRow,
  TravelPlaceLevel,
  TravelResortRow,
  TravelUsageScope,
} from "../types";
import { PlaceColumns } from "./place-columns";
import { PlaceEditor } from "./place-editor";
import { CARD_CLASS } from "./travel-ui";

export interface PlacesNav {
  sel: PlaceSelection;
  /** The column the editor shows. */
  focus: TravelPlaceLevel;
  /** Set while a new row is being added at this level. */
  adding: TravelPlaceLevel | null;
  /** A hotel name the Hotels column is narrowed to (after a jump from search or the table). */
  hotelHint: string;
  hotelPage: number;
}

export const EMPTY_NAV: PlacesNav = {
  sel: { country: null, destination: null, resort: null, hotel: null },
  focus: "country",
  adding: null,
  hotelHint: "",
  hotelPage: 1,
};

interface PlacesViewProps {
  canEdit: boolean;
  scope: TravelUsageScope;
  countries: readonly TravelCountryRow[];
  nav: PlacesNav;
  onNav: (next: PlacesNav) => void;
  onNotice: (text: string, kind: "ok" | "warn") => void;
}

/** The first of `list` with this id, or null. */
function byId<T extends { id: string }>(list: readonly T[], id: string | null): T | null {
  return id ? (list.find((x) => x.id === id) ?? null) : null;
}

export function PlacesView({ canEdit, scope, countries, nav, onNav, onNotice }: PlacesViewProps) {
  const places = useTravelPlaces(nav.sel.country);
  const hotelsQuery = useResortHotels(nav.sel.resort, nav.hotelPage, nav.hotelHint);

  const destinations: TravelDestinationNode[] = nav.sel.country ? (places.data?.destinations ?? []) : [];
  const country: TravelCountryRow | null = byId(countries, nav.sel.country);
  const destination: TravelDestinationNode | null = byId(destinations, nav.sel.destination);
  const resorts: TravelResortRow[] = destination?.resorts ?? [];
  const resort: TravelResortRow | null = byId(resorts, nav.sel.resort);
  const hotelRows: TravelHotelRow[] = hotelsQuery.data?.rows ?? [];
  const hotel: TravelHotelRow | null = byId(hotelRows, nav.sel.hotel);

  // What each level resolves to right now (a deleted or not-yet-loaded row counts as nothing selected).
  const resolved: PlaceSelection = {
    country: country?.id ?? null,
    destination: destination?.id ?? null,
    resort: resort?.id ?? null,
    hotel: hotel?.id ?? null,
  };
  const names = { country: country?.name ?? null, destination: destination?.name ?? null, resort: resort?.name ?? null };

  const pathTo = (level: TravelPlaceLevel): string => {
    const parents = PLACE_LEVELS.slice(0, PLACE_LEVELS.indexOf(level)).map((l) => (l === "hotel" ? null : names[l]));
    return parents.filter((x): x is string => !!x).join(" › ");
  };

  const model = ((): EditorModel | null => {
    if (nav.adding) {
      const level = nav.adding;
      const i = PLACE_LEVELS.indexOf(level);
      const parentLevel = i > 0 ? PLACE_LEVELS[i - 1] : null;
      const parentId = parentLevel ? resolved[parentLevel] : null;
      const siblings: Array<{ id: string; name: string }> =
        level === "country" ? [...countries] : level === "destination" ? destinations : level === "resort" ? resorts : hotelRows;
      const initial: PlaceForm = emptyPlaceForm();
      return {
        level,
        id: null,
        parentId,
        initial,
        crumb: i === 0 ? "All countries" : pathTo(level) ? `${pathTo(level)}` : "",
        usageText: "",
        inUse: false,
        siblings,
        resetKey: `new:${level}:${parentId}`,
      };
    }
    const level: TravelPlaceLevel | null = resolved[nav.focus]
      ? nav.focus
      : ([...PLACE_LEVELS].reverse().find((l) => resolved[l]) ?? null);
    if (!level) return null;
    const make = (id: string, initial: PlaceForm, parentId: string | null, usageText: string, inUse: boolean, siblings: Array<{ id: string; name: string }>): EditorModel => ({
      level,
      id,
      parentId,
      initial,
      crumb: level === "country" ? "All countries" : pathTo(level),
      usageText,
      inUse,
      siblings,
      resetKey: `${level}:${id}:${JSON.stringify(initial)}`,
    });
    if (level === "country" && country) {
      return make(country.id, countryForm(country), null, placeUsageText({ level, usage: country.usage, scope, childCount: country.destinationCount, hotelCount: country.hotelCount }), knownInUse(country.destinationCount, country.usage), [...countries]);
    }
    if (level === "destination" && destination) {
      return make(destination.id, destinationForm(destination), resolved.country, placeUsageText({ level, usage: destination.usage, scope, childCount: destination.resortCount, hotelCount: destination.hotelCount }), knownInUse(destination.resortCount, destination.usage), destinations);
    }
    if (level === "resort" && resort) {
      return make(resort.id, resortForm(resort), resolved.destination, placeUsageText({ level, usage: resort.usage, scope, childCount: resort.hotelCount, hotelCount: resort.hotelCount }), knownInUse(resort.hotelCount, resort.usage), resorts);
    }
    if (level === "hotel" && hotel) {
      return make(hotel.id, hotelForm(hotel), resolved.resort, placeUsageText({ level, usage: hotel.usage, scope, childCount: 0, hotelCount: 1, gaps: missingDetails(hotel) }), knownInUse(0, hotel.usage), hotelRows);
    }
    return null;
  })();

  const pick = (level: TravelPlaceLevel, id: string) => {
    const i = PLACE_LEVELS.indexOf(level);
    const sel: PlaceSelection = { ...resolved, [level]: id };
    for (const deeper of PLACE_LEVELS.slice(i + 1)) sel[deeper] = null;
    onNav({
      sel,
      focus: level,
      adding: null,
      hotelHint: level === "hotel" ? nav.hotelHint : "",
      hotelPage: level === "hotel" ? nav.hotelPage : 1,
    });
  };

  const add = (level: TravelPlaceLevel) => onNav({ ...nav, sel: resolved, adding: level, focus: level });

  return (
    <div className="flex flex-wrap items-start gap-4" data-testid="travel-places">
      <PlaceColumns
        canEdit={canEdit}
        countries={countries}
        destinations={destinations}
        resorts={resorts}
        hotels={hotelsQuery.data}
        hotelsLoading={hotelsQuery.isLoading}
        hotelPage={nav.hotelPage}
        hotelHint={nav.hotelHint}
        selection={resolved}
        focus={nav.adding ? null : (model?.level ?? null)}
        names={names}
        onPick={pick}
        onAdd={add}
        onHotelPage={(hotelPage) => onNav({ ...nav, hotelPage })}
        onClearHint={() => onNav({ ...nav, hotelHint: "", hotelPage: 1 })}
      />
      {model ? (
        <PlaceEditor
          canEdit={canEdit}
          model={model}
          onNotice={onNotice}
          onSaved={(level, id, name, created) => {
            if (!created) return onNav({ ...nav, adding: null });
            // A new hotel can sit on a later page of its resort, so narrow the column to it.
            onNav({ ...nav, sel: { ...resolved, [level]: id }, focus: level, adding: null, hotelHint: level === "hotel" ? name : nav.hotelHint, hotelPage: 1 });
          }}
          onRemoved={(level, _id, hidden) => {
            if (hidden) return;
            const i = PLACE_LEVELS.indexOf(level);
            const sel: PlaceSelection = { ...resolved, [level]: null };
            for (const deeper of PLACE_LEVELS.slice(i + 1)) sel[deeper] = null;
            onNav({ ...nav, sel, focus: PLACE_LEVELS[Math.max(0, i - 1)], adding: null });
          }}
        />
      ) : (
        <aside className={`${CARD_CLASS} flex min-w-0 flex-[1_1_340px] flex-col gap-2 border-[#FDE68A] p-[18px]`} data-testid="travel-editor-empty">
          <h2 className="m-0 text-lg font-semibold">Details</h2>
          <p className="m-0 text-[13px] text-[#4B5563]">
            Pick a {LEVEL_NAMES.country.one.toLowerCase()}, destination, resort or hotel to see its details{canEdit ? ", or use + to add one" : ""}.
          </p>
        </aside>
      )}
    </div>
  );
}
