import { normaliseHaysRef } from "@shared/booking-refs";
import type { OrgIsellSettingsRow } from "@shared/schema";
import type { IsellBookingRead } from "@shared/isell-check/isell-reader.contract";
import type { IsellOverview } from "@shared/isell-import/isell-overview.contract";
import { isellSettingsRepository } from "../isell-settings/isell-settings.repository";
import type { IsellClient } from "./isell-reader.client";
import { IsellReaderError } from "./isell-reader.errors";
import { parseOverview, parseOverviewMoney } from "./isell-reader.overview-parser";
import { parseReceipts, parseSearch, type ParsedReceiptsPage } from "./isell-reader.parser";
import { withReaderSession } from "./isell-reader.session";

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface ReaderServiceDeps {
  findSettings: typeof isellSettingsRepository.findByOrg;
  withSession: typeof withReaderSession;
  /** Moves a legacy "awaiting_confirm" agency to connected after a successful read (best effort; see healLegacyAwaiting). */
  healLegacy?: (orgId: string, now: Date) => Promise<void>;
}

const defaultDeps: ReaderServiceDeps = {
  findSettings: (orgId) => isellSettingsRepository.findByOrg(orgId),
  withSession: withReaderSession,
  healLegacy: async (orgId, now) => {
    await isellSettingsRepository.healLegacyAwaiting(orgId, now);
  },
};

/**
 * Runs the read in the agency's session. Agencies stuck in the old "awaiting_confirm" state (before there was no approval step)
 * are readable as soon as a trading name is known; the first successful read of one also moves it to connected and confirmed.
 */
async function withHeal<T>(deps: ReaderServiceDeps, orgId: string, settings: OrgIsellSettingsRow | null, fn: (client: IsellClient) => Promise<T>): Promise<T> {
  const result = await deps.withSession(orgId, fn);
  if (settings?.platformStatus === "awaiting_confirm" && deps.healLegacy) {
    try {
      await deps.healLegacy(orgId, new Date());
    } catch (err) {
      console.error("[isell-reader] could not move a legacy agency to connected:", err instanceof Error ? err.message : "unknown error");
    }
  }
  return result;
}

async function findBookingId(client: IsellClient, hayRef: string): Promise<string> {
  const found = await client.search(hayRef);
  if (found.portfolioId) return found.portfolioId;
  const parsed = parseSearch(found.html, hayRef);
  if (parsed.kind === "none") throw new IsellReaderError("not_found");
  if (parsed.kind === "many") throw new IsellReaderError("ambiguous_search");
  return parsed.bookingId;
}

/** The database keeps numeric(10,2). */
const MAX_PENCE = 9_999_999_999;
const fits = (pence: number | null): number | null => (pence !== null && Math.abs(pence) <= MAX_PENCE ? pence : null);

/**
 * iSell's "Total Cost" and "Profit" from the booking's Overview, read in the same session after the receipts succeeded. It is an
 * extra: whatever goes wrong here (page gone, layout, timeout, rate limit, another booking's page) gives nulls and never fails
 * the read, pauses the agency or backs it off. A total of zero or less is not a total.
 */
async function readOverviewMoney(client: IsellClient, bookingId: string, hayRef: string, tradingName: string): Promise<{ totalCostPence: number | null; profitPence: number | null }> {
  const none = { totalCostPence: null, profitPence: null };
  try {
    const money = parseOverviewMoney(await client.getOverviewHtml(bookingId));
    if (normaliseHaysRef(money.reference) !== hayRef || !sameName(money.tradingName, tradingName)) return none;
    const total = fits(money.totalCostPence);
    return { totalCostPence: total !== null && total > 0 ? total : null, profitPence: fits(money.profitPence) };
  } catch (err) {
    // Error codes and names only: never a reference or page text.
    console.warn("[isell-reader] overview not read:", err instanceof IsellReaderError ? err.code : err instanceof Error ? err.name : "error");
    return none;
  }
}

function pageMatches(page: ParsedReceiptsPage, hayRef: string): boolean {
  return normaliseHaysRef(page.reference) === hayRef;
}

export const isellReaderService = {
  /**
   * Reads one booking of one agency from iSell (read only). Fails closed: the page's Portfolio Reference must equal `hayRef`
   * (else wrong_booking) and its Trading Name must equal the agency's trading name (learnt and confirmed by the owner's passing Test login) (else wrong_agency). A cached
   * iSell booking id is only a shortcut: when its page is another booking, the reader searches once and checks again.
   */
  async readBooking(orgId: string, hayRefInput: string, cachedIsellBookingId?: string | null, deps: ReaderServiceDeps = defaultDeps): Promise<IsellBookingRead> {
    const hayRef = normaliseHaysRef(hayRefInput);
    if (!hayRef) throw new IsellReaderError("not_found", "not a HAY reference");

    const settings = await deps.findSettings(orgId);
    const expected = settings?.tradingNameExpected ?? null;
    // No trading name learnt yet (Test login has not passed): nothing is read, and nothing is paused or failed (the worker waits).
    if (!expected) throw new IsellReaderError("awaiting_confirmation");

    return withHeal(deps, orgId, settings, async (client) => {
      let bookingId = cachedIsellBookingId && /^\d+$/.test(cachedIsellBookingId) ? cachedIsellBookingId : null;
      let page: ParsedReceiptsPage | null = null;
      if (bookingId) {
        try {
          const cached = parseReceipts(await client.getReceiptsHtml(bookingId));
          if (pageMatches(cached, hayRef)) page = cached;
          else bookingId = null;
        } catch (err) {
          // A cached id that no longer opens (gone, or another layout for that id) is only a shortcut gone stale: search once.
          if (!(err instanceof IsellReaderError) || (err.code !== "not_found" && err.code !== "site_changed")) throw err;
          bookingId = null;
        }
      }
      if (!page) {
        bookingId = await findBookingId(client, hayRef);
        page = parseReceipts(await client.getReceiptsHtml(bookingId));
        if (!pageMatches(page, hayRef)) throw new IsellReaderError("wrong_booking", "reference differs");
      }
      if (!sameName(page.tradingName, expected)) throw new IsellReaderError("wrong_agency", "trading name differs");
      if (!bookingId) throw new IsellReaderError("not_found");
      const money = await readOverviewMoney(client, bookingId, hayRef, expected);
      return {
        ...money,
        haysRef: hayRef,
        isellBookingId: bookingId,
        bookedOn: page.bookedOn,
        departureDate: page.departureDate,
        bookingStatus: page.bookingStatus,
        dueDate: page.dueDate,
        balanceDuePence: page.balanceDuePence,
        tradingName: page.tradingName,
        receipts: page.receipts,
        refunds: page.refunds,
      };
    });
  },

  /**
   * Reads one booking for "New booking from HAY": its Overview page and its Receipts page in ONE session. Same checks as
   * readBooking: both pages must show the typed reference (else wrong_booking) and the agency's trading name (else
   * wrong_agency). Read only; nothing is written anywhere.
   */
  async readBookingForImport(orgId: string, hayRefInput: string, deps: ReaderServiceDeps = defaultDeps): Promise<{ overview: IsellOverview; read: IsellBookingRead }> {
    const hayRef = normaliseHaysRef(hayRefInput);
    if (!hayRef) throw new IsellReaderError("not_found", "not a HAY reference");

    const settings = await deps.findSettings(orgId);
    const expected = settings?.tradingNameExpected ?? null;
    if (!expected) throw new IsellReaderError("awaiting_confirmation");

    return withHeal(deps, orgId, settings, async (client) => {
      const bookingId = await findBookingId(client, hayRef);
      const overview = parseOverview(await client.getOverviewHtml(bookingId));
      if (normaliseHaysRef(overview.reference) !== hayRef) throw new IsellReaderError("wrong_booking", "reference differs");
      if (!sameName(overview.tradingName, expected)) throw new IsellReaderError("wrong_agency", "trading name differs");
      const receipts = parseReceipts(await client.getReceiptsHtml(bookingId));
      if (!pageMatches(receipts, hayRef)) throw new IsellReaderError("wrong_booking", "reference differs");
      if (!sameName(receipts.tradingName, expected)) throw new IsellReaderError("wrong_agency", "trading name differs");
      return {
        overview,
        read: {
          haysRef: hayRef,
          isellBookingId: bookingId,
          bookedOn: receipts.bookedOn,
          departureDate: receipts.departureDate,
          bookingStatus: receipts.bookingStatus,
          dueDate: receipts.dueDate,
          balanceDuePence: receipts.balanceDuePence,
          tradingName: receipts.tradingName,
          receipts: receipts.receipts,
          refunds: receipts.refunds,
          totalCostPence: fits(overview.financials.totalCost),
          profitPence: fits(overview.financials.profit),
        },
      };
    });
  },
};
