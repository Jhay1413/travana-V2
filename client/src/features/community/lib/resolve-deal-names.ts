import type { QueryClient } from "@tanstack/react-query";
import { lookupApi, lookupKeys } from "@/features/lookups";
import type { Airport } from "@/features/airport";
import type { QuoteFormValues } from "@/features/quote";
import { airportLabel, EMPTY_DEAL_NAMES, type DealNames } from "./to-community-deal";

export interface DealNameSources {
  queryClient: QueryClient;
  operators: readonly { id: string; name: string | null }[] | undefined;
  airports: readonly Airport[] | undefined;
}

const STALE_MS = 1000 * 60 * 30;

/** Runs a lookup through the query cache (the form has usually fetched it already); a failed lookup is just "no name". */
async function cached<T>(queryClient: QueryClient, queryKey: readonly unknown[], queryFn: () => Promise<T>): Promise<T | null> {
  try {
    return await queryClient.fetchQuery({ queryKey, queryFn, staleTime: STALE_MS });
  } catch {
    return null;
  }
}

/** The names behind the catalogue ids the form holds, for the card. Never throws; anything unknown is null. */
export async function resolveDealNames(values: QuoteFormValues, sources: DealNameSources): Promise<DealNames> {
  const { queryClient } = sources;
  const byIds = (kind: string, id: string) => lookupKeys.byIds(kind, [id]);

  const [countries, destinations, resorts, accommodations, boardBasis, lodges] = await Promise.all([
    values.country ? cached(queryClient, lookupKeys.countries, () => lookupApi.getCountries()) : null,
    values.destination
      ? cached(queryClient, byIds("destinations", values.destination), () => lookupApi.getDestinations(undefined, undefined, undefined, [values.destination]))
      : null,
    values.resort
      ? cached(queryClient, byIds("resorts", values.resort), () => lookupApi.getResorts(undefined, undefined, undefined, undefined, [values.resort]))
      : null,
    values.accommodationId
      ? cached(queryClient, byIds("accommodations", values.accommodationId), () =>
          lookupApi.getAccommodations(undefined, undefined, undefined, undefined, undefined, [values.accommodationId]),
        )
      : null,
    values.boardBasisId ? cached(queryClient, lookupKeys.boardBasis, () => lookupApi.getBoardBasis()) : null,
    values.lodgeId && values.parkId ? cached(queryClient, lookupKeys.lodges(values.parkId), () => lookupApi.getLodges(values.parkId)) : null,
  ]);

  const operator = values.tourOperatorId ? sources.operators?.find((o) => o.id === values.tourOperatorId) : undefined;
  const airport = values.outboundDepartAirportId ? sources.airports?.find((a) => a.id === values.outboundDepartAirportId) : undefined;

  return {
    ...EMPTY_DEAL_NAMES,
    country: countries?.find((c) => c.id === values.country)?.country_name ?? null,
    destination: destinations?.find((d) => d.id === values.destination)?.name ?? null,
    resort: resorts?.find((r) => r.id === values.resort)?.name ?? null,
    accommodation: accommodations?.find((a) => a.id === values.accommodationId)?.name ?? null,
    lodge: lodges?.find((l) => l.id === values.lodgeId)?.lodge_name ?? null,
    tourOperator: operator?.name ?? null,
    departureAirport: airport ? airportLabel(airport.airport_name, airport.airport_code) : null,
    boardBasis: boardBasis?.find((b) => b.id === values.boardBasisId)?.type ?? null,
  };
}
