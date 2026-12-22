import { ISELL_IMPORT_ROLES } from "@shared/isell-import/isell-import.contract";
import { isPendingCatalogueId, pendingToken, referencedPendingEntries, type PendingCatalogueEntry, type PendingPlaceEntry, type PendingRoomTypeEntry } from "@shared/isell-import/isell-pending-catalogue.contract";
import { afterCommit } from "../../config/database";
import { AppError } from "../../utils/error-handler";
import { hasAnyRole, holdsHomeworkerRole, type Scope } from "../../utils/scope";
import { recordCatalogueCreates } from "../../settings/catalogue-history/catalogue-history.record";
import { accommodationSettingsRepository } from "../../settings/accommodation/accommodation.repository";
import { resortSettingsRepository } from "../../settings/resort/resort.repository";
import { roomTypeSettingsRepository } from "../../settings/room-type/room-type.repository";
import { activityLogService } from "../activity-log/activity-log.service";
import { travelHiddenService } from "../travel-data/travel-hidden.service";
import { isellCatalogueRepository } from "./isell-catalogue.repository";
import { pendingCatalogueSchema } from "./isell-catalogue.validator";

// "Add the missing hotel on save": a booking filled from iSell may hold "new:<token>" instead of a hotel id, with the proposals
// next to it. This runs INSIDE the booking create / update transaction (the caller wraps it in withDbTransaction): it re-checks by
// name (a save a moment ago may have added the same hotel: that one is reused), adds the resort under its EXISTING destination and
// then the hotel under the resort, and hands back the booking rows with the real ids. Roll the booking back and nothing is added.
// A country or destination is never created.

type Row = Record<string, unknown>;

export interface CataloguePayload {
  pendingCatalogue?: unknown;
  primaryAccommodation?: Row | null;
  extraAccommodations?: Row[];
}

export interface ResolvedCataloguePayload {
  primaryAccommodation: Row | null | undefined;
  extraAccommodations: Row[] | undefined;
}

const accommodationIdOf = (row: Row | null | undefined): unknown => row?.accomodation_id;
const roomTypeOf = (row: Row | null | undefined): unknown => row?.room_type;

function accommodationRows(payload: CataloguePayload): Array<Row | null | undefined> {
  return [payload.primaryAccommodation, ...(payload.extraAccommodations ?? [])];
}

/** Every pending id the booking rows point at: hotels and room types. */
function usedPendingIds(payload: CataloguePayload): string[] {
  return accommodationRows(payload).flatMap((row) => [accommodationIdOf(row), roomTypeOf(row)]).filter(isPendingCatalogueId);
}

function assertMayAdd(scope: Scope): void {
  if (!scope.orgId) throw new AppError("Select an organisation first", 400);
  if (holdsHomeworkerRole(scope) || !hasAnyRole(scope.orgRoles, [...ISELL_IMPORT_ROLES])) throw new AppError("You do not have permission to add hotels to the catalogue", 403);
}

export const isellCatalogueService = {
  /** True when the payload holds a pending id (so the caller needs its transaction). */
  needsResolving(payload: CataloguePayload): boolean {
    return usedPendingIds(payload).length > 0;
  },

  /** Adds (or reuses) what the booking rows point at and returns the rows with real ids. Call inside the booking's transaction. */
  async resolve(scope: Scope, payload: CataloguePayload): Promise<ResolvedCataloguePayload> {
    const used = usedPendingIds(payload);
    if (used.length === 0) return { primaryAccommodation: payload.primaryAccommodation, extraAccommodations: payload.extraAccommodations };
    assertMayAdd(scope);

    const parsed = pendingCatalogueSchema.safeParse(payload.pendingCatalogue ?? []);
    if (!parsed.success) throw new AppError(parsed.error.errors[0]?.message ?? "Invalid new hotel", 400);
    const entries = parsed.data as PendingCatalogueEntry[];
    for (const id of used) if (!entries.some((e) => e.token === pendingToken(id))) throw new AppError("A new hotel or room type in this booking is missing its details. Pick it again.", 400);

    const needed = referencedPendingEntries(entries, used);
    const ids = new Map<string, string>();
    const createdResorts: string[] = [];
    const createdHotels: string[] = [];
    const createdRoomTypes: string[] = [];
    const addedNames: string[] = [];

    // Room types are plain names in the shared list: reuse one of that name, else add it.
    for (const entry of needed.filter((e): e is PendingRoomTypeEntry => e.kind === "roomType")) {
      await isellCatalogueRepository.lock(`room-type|${entry.name}`);
      const existing = await isellCatalogueRepository.findRoomTypeId(entry.name);
      if (existing) {
        ids.set(entry.token, existing);
        continue;
      }
      await travelHiddenService.assertNotHidden("room-types", entry.name);
      const row = await roomTypeSettingsRepository.create({ name: entry.name });
      ids.set(entry.token, row.id);
      createdRoomTypes.push(row.id);
      addedNames.push(entry.name);
    }

    for (const entry of needed.filter((e): e is PendingPlaceEntry => e.kind === "resort")) {
      const country = await isellCatalogueRepository.destinationCountry(entry.destinationId);
      if (!country || country !== entry.countryId) throw new AppError("That destination and country do not belong together", 400);
      await isellCatalogueRepository.lock(`resort|${entry.destinationId}|${entry.name}`);
      const existing = await isellCatalogueRepository.findResortId(entry.destinationId, entry.name);
      if (existing) {
        ids.set(entry.token, existing);
        continue;
      }
      await travelHiddenService.assertNotHidden("resort", entry.name, entry.destinationId);
      const row = await resortSettingsRepository.create({ name: entry.name, destination_id: entry.destinationId });
      ids.set(entry.token, row.id);
      createdResorts.push(row.id);
      addedNames.push(entry.name);
    }

    for (const entry of needed.filter((e): e is PendingPlaceEntry => e.kind === "hotel")) {
      let resortId = entry.resortId ?? (entry.resortToken ? ids.get(entry.resortToken) : undefined);
      if (!resortId) throw new AppError("A new hotel needs its resort", 400);
      if (entry.resortId) {
        // An existing resort the proposal named: it must exist and sit under the proposal's destination.
        const destinationId = await isellCatalogueRepository.resortDestination(entry.resortId);
        if (destinationId === undefined || destinationId !== entry.destinationId) throw new AppError("That resort is not in that destination", 400);
        const country = await isellCatalogueRepository.destinationCountry(entry.destinationId);
        if (!country || country !== entry.countryId) throw new AppError("That destination and country do not belong together", 400);
      }
      await isellCatalogueRepository.lock(`hotel|${resortId}|${entry.name}`);
      const existing = await isellCatalogueRepository.findHotelId(resortId, entry.name);
      if (existing) {
        ids.set(entry.token, existing);
        continue;
      }
      await travelHiddenService.assertNotHidden("hotel", entry.name, resortId);
      const row = await accommodationSettingsRepository.create({ name: entry.name, resorts_id: resortId }, {});
      ids.set(entry.token, row.id);
      createdHotels.push(row.id);
      addedNames.push(entry.name);
    }

    const real = (id: unknown): unknown => {
      if (!isPendingCatalogueId(id)) return id;
      const found = ids.get(pendingToken(id));
      if (!found) throw new AppError("A new hotel or room type in this booking could not be added", 400);
      return found;
    };
    const swap = (row: Row | null | undefined): Row | null | undefined => {
      if (!row) return row;
      const next: Row = { ...row };
      if ("accomodation_id" in row) next.accomodation_id = real(row.accomodation_id);
      if ("room_type" in row) next.room_type = real(row.room_type);
      return next;
    };

    // The history lines, the created-by stamps and the activity log describe work that is only real once the booking committed.
    if (createdResorts.length > 0 || createdHotels.length > 0 || createdRoomTypes.length > 0) {
      const actor = { userId: scope.userId, orgId: scope.orgId };
      afterCommit(() => {
        recordCatalogueCreates("resorts", createdResorts, actor);
        recordCatalogueCreates("accommodation-list", createdHotels, actor);
        recordCatalogueCreates("room-types", createdRoomTypes, actor);
        activityLogService.recordEntity(scope, "catalogue.added_from_isell", { type: "catalogue", id: createdHotels[0] ?? createdResorts[0] ?? createdRoomTypes[0] ?? null, label: addedNames[addedNames.length - 1] ?? null }, { summary: `Added to the catalogue from iSell: ${addedNames.join(", ")}`, metadata: { hotels: createdHotels.length, resorts: createdResorts.length, roomTypes: createdRoomTypes.length } });
      });
    }

    return { primaryAccommodation: swap(payload.primaryAccommodation), extraAccommodations: payload.extraAccommodations?.map((r) => swap(r) as Row) };
  },
};
