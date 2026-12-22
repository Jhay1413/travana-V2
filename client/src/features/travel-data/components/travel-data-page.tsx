import { useState } from "react";
import { Search } from "lucide-react";
import { saveBlob } from "@/lib/save-blob";
import { cn } from "@/lib/utils";
import { travelDataApi } from "../api/travel-data.api";
import { useTravelOverview, useTravelSearch, useTravelTypes } from "../api/use-travel-data";
import {
  TILE_LABELS,
  hitPath,
  requestErrorMessage,
  selectionFromHit,
  tileSub,
  tileTarget,
  type TileKey,
} from "../lib/travel-data";
import type { TravelHotelFilter, TravelHotelRow, TravelSearchHit, TravelTab } from "../types";
import { HotelsTable } from "./hotels-table";
import { ImportDialog } from "./import-dialog";
import { EMPTY_NAV, PlacesView, type PlacesNav } from "./places-view";
import { LevelPill } from "./travel-ui";
import { TypeList } from "./type-list";

interface TravelDataPageProps {
  /** true = Super Admin (edit, import, export); false = agency owners, read only. */
  canEdit: boolean;
}

interface Notice {
  text: string;
  kind: "ok" | "warn";
}

const TABS: ReadonlyArray<{ key: TravelTab; label: string }> = [
  { key: "places", label: "Places" },
  { key: "hotels", label: "All hotels" },
  { key: "boards", label: "Board types" },
  { key: "rooms", label: "Room types" },
  { key: "packages", label: "Package types" },
];

const TILE_KEYS: readonly TileKey[] = ["countries", "destinations", "resorts", "hotels", "boards", "rooms", "packages"];

export function TravelDataPage({ canEdit }: TravelDataPageProps) {
  const overview = useTravelOverview();
  const boardTypes = useTravelTypes("board-basis");
  const roomTypes = useTravelTypes("room-types");
  const packageTypes = useTravelTypes("package-types");
  const [tab, setTab] = useState<TravelTab>("places");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [hotelFilter, setHotelFilter] = useState<TravelHotelFilter>("all");
  const [hotelsPage, setHotelsPage] = useState(1);
  const [nav, setNav] = useState<PlacesNav>(EMPTY_NAV);
  const [importOpen, setImportOpen] = useState(false);
  const search = useTravelSearch(query);

  const searching = query.trim().length > 0;
  const data = overview.data;

  const say = (text: string, kind: "ok" | "warn" = "ok") => setNotice({ text, kind });
  const goTab = (next: TravelTab) => {
    setTab(next);
    setNotice(null);
  };

  const openHit = (hit: Pick<TravelSearchHit, "level" | "id" | "name" | "countryId" | "destinationId" | "resortId">) => {
    if (hit.level === "hotel" && !hit.resortId) {
      say(`${hit.name} isn’t in a resort yet, so it can’t be opened here.`, "warn");
      return;
    }
    setQuery("");
    setTab("places");
    setNotice(null);
    setNav({ sel: selectionFromHit(hit), focus: hit.level, adding: null, hotelHint: hit.level === "hotel" ? hit.name : "", hotelPage: 1 });
  };

  const openHotel = (h: TravelHotelRow) => openHit({ level: "hotel", id: h.id, name: h.name, countryId: h.countryId, destinationId: h.destinationId, resortId: h.resortId });

  const hiddenIn = (rows: ReadonlyArray<{ isActive: boolean }> | undefined) => (rows ?? []).filter((r) => !r.isActive).length;
  const tileValues: Record<TileKey, { value: number; hidden: number }> | null = data
    ? {
        countries: { value: data.totals.countries, hidden: data.totals.hiddenByLevel.countries },
        destinations: { value: data.totals.destinations, hidden: data.totals.hiddenByLevel.destinations },
        resorts: { value: data.totals.resorts, hidden: data.totals.hiddenByLevel.resorts },
        hotels: { value: data.totals.hotels, hidden: data.totals.hiddenByLevel.hotels },
        boards: { value: data.types["board-basis"], hidden: hiddenIn(boardTypes.data) },
        rooms: { value: data.types["room-types"], hidden: hiddenIn(roomTypes.data) },
        packages: { value: data.types["package-types"], hidden: hiddenIn(packageTypes.data) },
      }
    : null;

  const clickTile = (key: TileKey) => {
    const target = tileTarget(key, data?.totals.hotelsMissingDetails ?? 0);
    goTab(target.tab);
    if (target.hotelFilter) {
      setHotelFilter(target.hotelFilter);
      setHotelsPage(1);
    }
  };

  const doExport = async () => {
    try {
      saveBlob(await travelDataApi.exportCsv(), "travel-data.csv");
      say("Export ready: travel-data.csv has every country, destination, resort and hotel.");
    } catch (e) {
      say(requestErrorMessage(e, "The export failed."), "warn");
    }
  };

  const hits = search.data ?? [];
  const shortQuery = searching && query.trim().length < 2;

  return (
    <div className="flex flex-col gap-5 text-sm text-[#1F2937]" data-testid="page-travel-data">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[13px] text-[#4B5563]">Settings</div>
          <h1 className="m-0 mt-0.5 text-[28px] font-semibold">Travel data</h1>
          <p className="m-0 mt-1 text-[#4B5563]" data-testid="text-travel-subtitle">
            Countries, destinations, resorts and hotels, plus the board types, room types and package types agents pick from in quotes.
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              data-testid="button-travel-import"
              className="h-11 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-4 font-semibold"
            >
              Import from CSV
            </button>
            <button
              type="button"
              onClick={() => void doExport()}
              data-testid="button-travel-export"
              className="h-11 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white px-4 font-semibold"
            >
              Export
            </button>
          </div>
        ) : null}
      </div>

      {overview.isError ? (
        <div role="alert" className="rounded-[18px] border border-[#FECACA] bg-[#FEF2F2] p-6 text-[#B91C1C]" data-testid="travel-error">
          Couldn’t load the travel data.{" "}
          <button type="button" className="cursor-pointer font-semibold underline" onClick={() => void overview.refetch()} data-testid="button-travel-reload">
            Try again
          </button>
        </div>
      ) : null}
      {overview.isLoading ? (
        <p className="py-16 text-center text-[#4B5563]" data-testid="travel-loading">
          Loading…
        </p>
      ) : null}

      {data && tileValues ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7" data-testid="travel-tiles">
            {TILE_KEYS.map((key) => {
              const sub = tileSub(key, tileValues[key].hidden, data.totals.hotelsMissingDetails);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => clickTile(key)}
                  data-testid={`tile-${key}`}
                  className="flex cursor-pointer flex-col items-start gap-0.5 rounded-2xl border border-[#E3E8EF] bg-white px-4 py-3.5 text-left text-[#1F2937]"
                >
                  <span className="text-xs text-[#4B5563]">{TILE_LABELS[key]}</span>
                  <span className="text-[26px] font-bold leading-[1.2]" data-testid={`tile-value-${key}`}>
                    {tileValues[key].value}
                  </span>
                  <span className={cn("text-[11px] font-semibold", sub.warn ? "text-[#B45309]" : "text-[#4B5563]")} data-testid={`tile-sub-${key}`}>
                    {sub.text}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Data" className="flex gap-1 rounded-[14px] border border-[#E3E8EF] bg-white p-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => goTab(t.key)}
                  data-testid={`tab-${t.key}`}
                  className={cn(
                    "min-h-10 cursor-pointer rounded-[10px] border-0 px-4 text-[13px] font-semibold",
                    tab === t.key ? "bg-[#1F2D44] text-white" : "bg-transparent text-[#374151]",
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <label className="flex h-11 min-w-[320px] items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-3">
              <Search aria-hidden className="h-4 w-4 text-[#4B5563]" strokeWidth={2} />
              <span className="sr-only">Search everything</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any country, resort or hotel…"
                data-testid="input-travel-search"
                className="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
              />
            </label>
          </div>

          {notice ? (
            <div
              role="status"
              data-testid="travel-notice"
              className={cn(
                "rounded-xl border px-3.5 py-2.5 font-semibold",
                notice.kind === "warn" ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]" : "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]",
              )}
            >
              {notice.text}
            </div>
          ) : null}

          {searching ? (
            <section aria-label="Search results" className="rounded-[18px] border border-[#E3E8EF] bg-white px-4 py-2" data-testid="travel-search-results">
              {shortQuery ? <p className="my-2.5 px-1 text-[#4B5563]">Type at least 2 letters.</p> : null}
              {hits.map((hit) => (
                <button
                  key={`${hit.level}-${hit.id}`}
                  type="button"
                  onClick={() => openHit(hit)}
                  data-testid={`result-${hit.level}-${hit.id}`}
                  className="flex w-full cursor-pointer items-center gap-3 border-0 border-t border-[#F1F4F8] bg-transparent px-1 py-2.5 text-left text-[#1F2937] first:border-t-0"
                >
                  <LevelPill level={hit.level} />
                  <b className="font-semibold">{hit.name}</b>
                  <span className="text-xs text-[#4B5563]">{hitPath(hit)}</span>
                  {!hit.isActive ? <span className="text-xs text-[#9CA3AF]">Hidden</span> : null}
                </button>
              ))}
              {!shortQuery && search.isSuccess && hits.length === 0 ? (
                <p className="my-2.5 px-1 text-[#4B5563]" data-testid="text-search-empty">
                  Nothing found. Check the spelling{canEdit ? ", or add it below" : ""}.
                </p>
              ) : null}
              {search.isError ? <p className="my-2.5 px-1 font-semibold text-[#B91C1C]">The search failed. Try again.</p> : null}
            </section>
          ) : null}

          {!searching && tab === "places" ? (
            <PlacesView canEdit={canEdit} scope={data.scope} countries={data.countries} nav={nav} onNav={setNav} onNotice={say} />
          ) : null}
          {!searching && tab === "hotels" ? (
            <HotelsTable
              canEdit={canEdit}
              filter={hotelFilter}
              page={hotelsPage}
              onFilter={(f) => {
                setHotelFilter(f);
                setHotelsPage(1);
              }}
              onPage={setHotelsPage}
              onOpen={openHotel}
            />
          ) : null}
          {!searching && tab === "boards" ? <TypeList kind="board-basis" canEdit={canEdit} onNotice={say} /> : null}
          {!searching && tab === "rooms" ? <TypeList kind="room-types" canEdit={canEdit} onNotice={say} /> : null}
          {!searching && tab === "packages" ? <TypeList kind="package-types" canEdit={canEdit} onNotice={say} /> : null}
        </>
      ) : null}

      {canEdit ? <ImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={(text) => say(text)} /> : null}
    </div>
  );
}
