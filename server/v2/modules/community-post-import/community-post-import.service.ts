import { COMMUNITY_POST_SOURCE_JSON_IMPORT } from "@shared/schema";
import { AppError } from "../../utils/error-handler";
import { packageTypeSettingsService } from "../../settings/package-type/package-type.service";
import { communityPostIngestService } from "../community-post-ingest/community-post-ingest.service";
import { countrySettingsService } from "../../settings/country/country.service";
import { isellImportRepository } from "../isell-import/isell-import.repository";
import { lodgeNameCandidates, matchLodge } from "../isell-import/isell-import.lodge";
import { jsonMapperRepository } from "../json-mapper/json-mapper.repository";
import { jsonMapperService } from "../json-mapper/json-mapper.service";
import {
  buildExternalId,
  buildFormValues,
  cruiseStayHotels,
  holidayTypeName,
  IMPORT_HOTEL_ONLY_TYPE_NAME,
  IMPORT_PACKAGE_TYPE_NAME,
  toMapperInput,
  toPostInput,
} from "./community-post-import.mapper";
import type { FormExtras, ImportCruise, ImportDeal, ImportDealResult, ImportLodge, ImportResponse, ImportTotals, ResolvedLodge } from "./community-post-import.types";
import { parseImportDeal } from "./community-post-import.validator";

/** The package type to store in the form: the deal's own type (Package Holiday when Hotel Only is not set up). */
async function resolvePackageTypeId(typeName: string, cache: Map<string, string | null>): Promise<string> {
  const lookup = async (name: string): Promise<string | null> => {
    if (!cache.has(name)) cache.set(name, (await packageTypeSettingsService.findByName(name))?.id ?? null);
    return cache.get(name) ?? null;
  };
  const id = (await lookup(typeName)) ?? (typeName === IMPORT_HOTEL_ONLY_TYPE_NAME ? await lookup(IMPORT_PACKAGE_TYPE_NAME) : null);
  if (!id) throw new AppError(`The "${typeName === IMPORT_HOTEL_ONLY_TYPE_NAME ? IMPORT_PACKAGE_TYPE_NAME : typeName}" holiday type is not set up`, 500);
  return id;
}

/** The country's name for a catalogue id (cached per import), or null when it cannot be found. */
async function countryNameOf(countryId: string, cache: Map<string, string | null>): Promise<string | null> {
  if (!cache.has(countryId)) {
    try {
      cache.set(countryId, (await countrySettingsService.findById(countryId)).country_name || null);
    } catch {
      cache.set(countryId, null);
    }
  }
  return cache.get(countryId) ?? null;
}

/**
 * The catalogue lodge (and park) of a hot tub break, read only (a lodge or park is never created): the lodge code first, then
 * the lodge name inside the park (the same matching Fill from iSell uses). Not found, or more than one match, leaves the
 * lodge blank with a warning; the park is still filled when it can be found by name.
 */
async function resolveLodge(lodge: ImportLodge, warnings: string[]): Promise<ResolvedLodge> {
  if (lodge.lodgeCode) {
    const byCode = await jsonMapperRepository.findLodgeByCode(lodge.lodgeCode);
    if (byCode) return { lodgeId: byCode.id, parkId: byCode.park_id ?? "" };
  }
  const found = matchLodge(await isellImportRepository.findLodgesByName(lodgeNameCandidates(lodge.lodgeName, null)), lodge.parkName);
  if (found?.state === "matched") return { lodgeId: found.lodgeId, parkId: found.parkId ?? "" };
  warnings.push(found?.state === "ambiguous" ? `More than one lodge matches: ${lodge.lodgeName}` : `Lodge not found in the lodge list: ${lodge.lodgeName}`);
  const park = await jsonMapperRepository.findParkByName(lodge.parkName);
  return { lodgeId: "", parkId: park?.id ?? "" };
}

/** The catalogue's spelling of the cruise line and ship (read only), kept as the file wrote them with a warning when unknown. */
async function resolveCruiseNames(cruise: ImportCruise, warnings: string[]): Promise<{ cruiseLine: string; shipName: string }> {
  const found = await isellImportRepository.findCruiseLineAndShip(cruise.shipName, cruise.cruiseLine);
  if (!found.cruiseLine) warnings.push(`Cruise line not in the cruise line list: ${cruise.cruiseLine}`);
  if (!found.ship) warnings.push(`Ship not in the ship list: ${cruise.shipName}`);
  return { cruiseLine: found.cruiseLine ?? cruise.cruiseLine, shipName: found.ship ?? cruise.shipName };
}

/** The lookups a cruise or hot tub deal needs on top of the mapper's ids; a plain hotel deal needs none. */
async function resolveExtras(deal: ImportDeal, ids: Awaited<ReturnType<typeof jsonMapperService.mapJsonToIds>>, warnings: string[]): Promise<FormExtras> {
  if (deal.lodge) return { lodge: await resolveLodge(deal.lodge, warnings) };
  if (deal.cruise) {
    const names = await resolveCruiseNames(deal.cruise, warnings);
    // The mapper resolved the pre / post hotels in the order they were passed; one it could not resolve is left out with a warning.
    const hotels = cruiseStayHotels(deal).flatMap((h, i) => {
      const accommodationId = ids.extraAccommodations?.[i]?.accommodationId ?? "";
      if (!accommodationId) {
        warnings.push(`The ${h.stay}-cruise hotel was not found in the hotel list and was left out: ${h.name}`);
        return [];
      }
      return [{ stay: h.stay, nights: h.nights, accommodationId }];
    });
    return { cruise: { ...names, hotels } };
  }
  return {};
}

function failure(index: number, error: string, externalId: string | null = null, title: string | null = null): ImportDealResult {
  return { index, externalId, title, outcome: "failed", error, warnings: [] };
}

function titleOf(item: unknown): string | null {
  const deal = item as { hotel?: { name?: unknown }; cruise?: { ship_name?: unknown }; lodge?: { lodge_name?: unknown } } | null;
  const name = deal?.hotel?.name ?? deal?.lodge?.lodge_name ?? deal?.cruise?.ship_name;
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 200) : null;
}

function totalsOf(results: ImportDealResult[]): ImportTotals {
  const count = (outcome: ImportDealResult["outcome"]) => results.filter((r) => r.outcome === outcome).length;
  return { received: results.length, created: count("created"), updated: count("updated"), ignored: count("ignored"), failed: count("failed") };
}

export const communityPostImportService = {
  /**
   * Imports the deals of a JSON file as community posts (source "json-import"), one by one: a bad deal is reported and never
   * fails the others. Each post stores the full quote form in form_values. Catalogue names are resolved with the Import Deal
   * mapper in its no-agency mode: missing GLOBAL rows (country, destination, resort, hotel, airport) may be added, but no tour
   * operator is created or linked to any agency. Re-importing the same deal updates its post (and revives a withdrawn one).
   */
  async importDeals(items: readonly unknown[], userId: string): Promise<ImportResponse> {
    const results: ImportDealResult[] = [];
    const packageTypes = new Map<string, string | null>();
    const countryNames = new Map<string, string | null>();

    for (const [index, item] of items.entries()) {
      const parsed = parseImportDeal(item);
      if (!parsed.ok) {
        results.push(failure(index, parsed.error, null, titleOf(item)));
        continue;
      }
      const { deal } = parsed;
      let externalId: string | null = null;
      try {
        externalId = buildExternalId(deal);
        const ids = await jsonMapperService.mapJsonToIds(toMapperInput(deal), null, userId, false);
        const warnings = [...ids.warnings];
        // No country in the file: the post takes the name of the country the mapper resolved, so it lands in the right region tile.
        let postDeal = deal;
        if (!deal.country) {
          const resolved = ids.countryId ? await countryNameOf(ids.countryId, countryNames) : null;
          if (resolved) postDeal = { ...deal, country: resolved };
          else warnings.push("No country: the deal will show under Other");
        }
        const post = toPostInput(postDeal);
        const holidayTypeId = await resolvePackageTypeId(holidayTypeName(deal), packageTypes);
        const extras = await resolveExtras(deal, ids, warnings);
        const formValues = buildFormValues(deal, ids, holidayTypeId, post.dealUrl, extras);
        const saved = await communityPostIngestService.upsert(externalId, post, item, {
          source: COMMUNITY_POST_SOURCE_JSON_IMPORT,
          formValues: { ...formValues },
        });
        if (deal.flightsIgnored) warnings.push(`${holidayTypeName(deal)} deal: the flights in the file were ignored`);
        if (post.currency !== "GBP") warnings.push(`Priced in ${post.currency}: agencies can only add deals priced in pounds (GBP).`);
        results.push({ index, externalId, title: deal.title, outcome: saved.outcome, warnings });
      } catch (err) {
        const message = err instanceof AppError || (err as { name?: string }).name === "ZodError" ? errorText(err) : "Could not save this deal";
        if (!(err instanceof AppError)) console.error(`[community-post-import] deal ${index} failed:`, err instanceof Error ? err.message : err);
        results.push(failure(index, message, externalId, deal.title));
      }
    }
    return { results, totals: totalsOf(results) };
  },
};

function errorText(err: unknown): string {
  if (err instanceof AppError) return err.message;
  const issue = (err as { errors?: { path: (string | number)[]; message: string }[] }).errors?.[0];
  return issue ? `${issue.path.join(".") || "deal"}: ${issue.message}` : "Invalid deal";
}
