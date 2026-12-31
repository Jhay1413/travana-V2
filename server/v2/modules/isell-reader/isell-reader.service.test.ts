import { describe, expect, it, vi } from "vitest";
import type { OrgIsellSettingsRow } from "@shared/schema";
import type { IsellClient } from "./isell-reader.client";
import { IsellReaderError } from "./isell-reader.errors";
import { fixture } from "./isell-reader.fixtures";
import { isellReaderService, type ReaderServiceDeps } from "./isell-reader.service";

const CONFIRMED = { tradingNameExpected: "Test Travel Deals", tradingNameConfirmedAt: new Date("2026-12-01T00:00:00Z") } as OrgIsellSettingsRow;

interface Pages {
  search?: { html: string; portfolioId: string | null };
  receipts: Record<string, string>;
}

function setup(pages: Pages, settings: Partial<OrgIsellSettingsRow> | null = CONFIRMED) {
  const client = {
    search: vi.fn().mockResolvedValue(pages.search ?? { html: fixture("search-one.html"), portfolioId: null }),
    getReceiptsHtml: vi.fn(async (id: string) => pages.receipts[id] ?? fixture("receipts-other-ref.html")),
  };
  const deps: ReaderServiceDeps = {
    findSettings: vi.fn().mockResolvedValue(settings === null ? null : { ...CONFIRMED, ...settings }),
    withSession: (async (_org: string, fn: (c: IsellClient) => Promise<unknown>) => fn(client as unknown as IsellClient)) as ReaderServiceDeps["withSession"],
  };
  return { client, deps };
}

describe("isellReaderService.readBooking", () => {
  it("searches, reads receipts and returns the booking", async () => {
    const { client, deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } });
    const out = await isellReaderService.readBooking("org", "hay-1000001", null, deps);
    expect(out).toMatchObject({ haysRef: "HAY-1000001", isellBookingId: "10000001", balanceDuePence: 132040, tradingName: "Test Travel Deals", departureDate: "2027-09-11", dueDate: "2027-08-10", bookedOn: "2026-03-02" });
    expect(out.receipts).toHaveLength(1);
    expect(client.search).toHaveBeenCalledWith("HAY-1000001");
  });

  it("uses a cached iSell booking id without searching, when its page is the same booking", async () => {
    const { client, deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } });
    const out = await isellReaderService.readBooking("org", "HAY-1000001", "10000001", deps);
    expect(out.isellBookingId).toBe("10000001");
    expect(client.search).not.toHaveBeenCalled();
  });

  it("a stale cached id (page is another booking) falls back to one search", async () => {
    const { client, deps } = setup({ receipts: { "99999999": fixture("receipts-other-ref.html"), "10000001": fixture("receipts-single.html") } });
    const out = await isellReaderService.readBooking("org", "HAY-1000001", "99999999", deps);
    expect(out.isellBookingId).toBe("10000001");
    expect(client.search).toHaveBeenCalledOnce();
  });

  it("search with no hit is not_found, with two hits ambiguous_search", async () => {
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, setup({ search: { html: fixture("search-none.html"), portfolioId: null }, receipts: {} }).deps)).rejects.toMatchObject({ code: "not_found" });
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, setup({ search: { html: fixture("search-two.html"), portfolioId: null }, receipts: {} }).deps)).rejects.toMatchObject({ code: "ambiguous_search" });
  });

  it("the page's Portfolio Reference must equal the job's: otherwise wrong_booking", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-other-ref.html") } });
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).rejects.toMatchObject({ code: "wrong_booking" });
  });

  it("the page's Trading Name must equal the agency's confirmed one: otherwise wrong_agency (tenant isolation)", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-other-agency.html") } });
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).rejects.toMatchObject({ code: "wrong_agency" });
  });

  it("compares the trading name without case or spacing differences", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } }, { tradingNameExpected: "  TEST travel deals " });
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).resolves.toBeDefined();
  });

  it("a cached id whose page is gone (not_found) or changed (site_changed) falls back to one search and retries", async () => {
    for (const code of ["not_found", "site_changed"] as const) {
      const { client, deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } });
      client.getReceiptsHtml.mockImplementationOnce(async () => {
        throw new IsellReaderError(code);
      });
      const out = await isellReaderService.readBooking("org", "HAY-1000001", "77777777", deps);
      expect(out.isellBookingId).toBe("10000001");
      expect(client.search).toHaveBeenCalledOnce();
    }
  });

  it("other errors of a cached read (timeout) are not hidden by a search", async () => {
    const { client, deps } = setup({ receipts: {} });
    client.getReceiptsHtml.mockRejectedValueOnce(new IsellReaderError("timeout"));
    await expect(isellReaderService.readBooking("org", "HAY-1000001", "77777777", deps)).rejects.toMatchObject({ code: "timeout" });
    expect(client.search).not.toHaveBeenCalled();
  });

  it("refuses to read at all until Test login has learnt the trading name (nothing is fetched)", async () => {
    for (const settings of [null, { tradingNameExpected: null }] as const) {
      const { client, deps } = setup({ receipts: {} }, settings);
      await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).rejects.toMatchObject({ code: "awaiting_confirmation" });
      expect(client.search).not.toHaveBeenCalled();
      expect(client.getReceiptsHtml).not.toHaveBeenCalled();
    }
  });

  it("a layout change surfaces as site_changed", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-layout-changed.html") } });
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).rejects.toMatchObject({ code: "site_changed" });
  });

  it("a value that is not a HAY reference is not_found and reads nothing", async () => {
    const { client, deps } = setup({ receipts: {} });
    const err = await isellReaderService.readBooking("org", "ABC", null, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IsellReaderError);
    expect((err as IsellReaderError).code).toBe("not_found");
    expect(client.search).not.toHaveBeenCalled();
  });
});

describe("isellReaderService.readBooking: Total Cost and Profit from the Overview", () => {
  const withOverview = (overview: () => Promise<string>) => {
    const { client, deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } });
    const getOverviewHtml = vi.fn(overview);
    Object.assign(client, { getOverviewHtml });
    return { getOverviewHtml, deps };
  };

  it("reads them in the same session, with one request for the booking's Overview", async () => {
    const { getOverviewHtml, deps } = withOverview(async () => fixture("overview-package.html"));
    const out = await isellReaderService.readBooking("org", "HAY-1000001", null, deps);
    expect(out).toMatchObject({ totalCostPence: 240000, profitPence: 30000 });
    expect(getOverviewHtml).toHaveBeenCalledOnce();
    expect(getOverviewHtml).toHaveBeenCalledWith("10000001");
  });

  it("does not depend on the passenger or element layout", async () => {
    const { deps } = withOverview(async () => fixture("overview-no-passenger-section.html"));
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).resolves.toMatchObject({ totalCostPence: expect.any(Number) });
  });

  it("any failure of the Overview still returns the receipts, with both values null", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const code of ["rate_limited", "timeout", "http_5xx", "site_changed", "not_found", "no_access"] as const) {
      const { deps } = withOverview(async () => {
        throw new IsellReaderError(code);
      });
      const out = await isellReaderService.readBooking("org", "HAY-1000001", null, deps);
      expect(out).toMatchObject({ totalCostPence: null, profitPence: null });
      expect(out.receipts).toHaveLength(1);
    }
  });

  it("an Overview of another booking or agency is ignored", async () => {
    for (const html of [fixture("overview-package.html").replace("HAY-1000001", "HAY-9999999"), fixture("overview-package.html").replace(/Test Travel Deals/g, "Other Travel Co")]) {
      const { deps } = withOverview(async () => html);
      await expect(isellReaderService.readBooking("org", "HAY-1000001", null, deps)).resolves.toMatchObject({ totalCostPence: null, profitPence: null });
    }
  });
});

describe("isellReaderService.readBookingForImport", () => {
  function setupImport(overviewHtml: string, receiptsHtml: string, settings: Partial<OrgIsellSettingsRow> | null = CONFIRMED) {
    const client = {
      search: vi.fn().mockResolvedValue({ html: fixture("search-one.html"), portfolioId: null }),
      getOverviewHtml: vi.fn(async () => overviewHtml),
      getReceiptsHtml: vi.fn(async () => receiptsHtml),
    };
    const deps: ReaderServiceDeps = {
      findSettings: vi.fn().mockResolvedValue(settings === null ? null : { ...CONFIRMED, ...settings }),
      withSession: (async (_org: string, fn: (c: IsellClient) => Promise<unknown>) => fn(client as unknown as IsellClient)) as ReaderServiceDeps["withSession"],
    };
    return { client, deps };
  }

  it("searches once, reads the overview and the receipts in one session and returns both", async () => {
    const { client, deps } = setupImport(fixture("overview-package.html"), fixture("receipts-single.html"));
    const out = await isellReaderService.readBookingForImport("org", "hay-1000001", deps);
    expect(out.overview.reference).toBe("HAY-1000001");
    expect(out.overview.passengers).toHaveLength(3);
    expect(out.read).toMatchObject({ haysRef: "HAY-1000001", isellBookingId: "10000001", tradingName: "Test Travel Deals", balanceDuePence: 132040 });
    expect(out.read.receipts).toHaveLength(1);
    expect(client.search).toHaveBeenCalledOnce();
    expect(client.getOverviewHtml).toHaveBeenCalledWith("10000001");
    expect(client.getReceiptsHtml).toHaveBeenCalledWith("10000001");
  });

  it("not a HAY reference is not_found and nothing is read", async () => {
    const { client, deps } = setupImport(fixture("overview-package.html"), fixture("receipts-single.html"));
    await expect(isellReaderService.readBookingForImport("org", "nope", deps)).rejects.toMatchObject({ code: "not_found" });
    expect(client.search).not.toHaveBeenCalled();
  });

  it("an unknown trading name reads nothing", async () => {
    const { client, deps } = setupImport(fixture("overview-package.html"), fixture("receipts-single.html"), { tradingNameExpected: null });
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", deps)).rejects.toMatchObject({ code: "awaiting_confirmation" });
    expect(client.search).not.toHaveBeenCalled();
  });

  it("an overview that shows another reference is wrong_booking", async () => {
    const { client, deps } = setupImport(fixture("overview-package.html").replace("HAY-1000001", "HAY-1000009"), fixture("receipts-single.html"));
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", deps)).rejects.toMatchObject({ code: "wrong_booking" });
    expect(client.getReceiptsHtml).not.toHaveBeenCalled();
  });

  it("an overview of another agency is wrong_agency before the receipts are read (tenant isolation)", async () => {
    const { client, deps } = setupImport(fixture("overview-package.html").replace(/Test Travel Deals/g, "Other Agency Ltd"), fixture("receipts-single.html"));
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", deps)).rejects.toMatchObject({ code: "wrong_agency" });
    expect(client.getReceiptsHtml).not.toHaveBeenCalled();
  });

  it("receipts of another reference or agency are refused too", async () => {
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", setupImport(fixture("overview-package.html"), fixture("receipts-other-ref.html")).deps)).rejects.toMatchObject({ code: "wrong_booking" });
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", setupImport(fixture("overview-package.html"), fixture("receipts-other-agency.html")).deps)).rejects.toMatchObject({ code: "wrong_agency" });
  });

  it("a changed overview layout is site_changed", async () => {
    const { deps } = setupImport(fixture("overview-layout-changed.html"), fixture("receipts-single.html"));
    await expect(isellReaderService.readBookingForImport("org", "HAY-1000001", deps)).rejects.toMatchObject({ code: "site_changed" });
  });
});

describe("legacy awaiting_confirm agencies", () => {
  it("are read once a trading name is known (no confirmation needed) and are moved to connected after the read", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } }, { platformStatus: "awaiting_confirm", tradingNameConfirmedAt: null } as never);
    const heal = vi.fn().mockResolvedValue(undefined);
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, { ...deps, healLegacy: heal })).resolves.toBeDefined();
    expect(heal).toHaveBeenCalledWith("org", expect.any(Date));
  });

  it("a connected agency is not touched, and a failed heal never fails the read", async () => {
    const { deps } = setup({ receipts: { "10000001": fixture("receipts-single.html") } });
    const heal = vi.fn();
    await isellReaderService.readBooking("org", "HAY-1000001", null, { ...deps, healLegacy: heal });
    expect(heal).not.toHaveBeenCalled();
    const legacy = setup({ receipts: { "10000001": fixture("receipts-single.html") } }, { platformStatus: "awaiting_confirm" } as never);
    await expect(isellReaderService.readBooking("org", "HAY-1000001", null, { ...legacy.deps, healLegacy: vi.fn().mockRejectedValue(new Error("db down")) })).resolves.toBeDefined();
  });
});
