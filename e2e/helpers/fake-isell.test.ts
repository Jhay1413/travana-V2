import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IsellClient } from "../../server/v2/modules/isell-reader/isell-reader.client";
import { IsellReaderError } from "../../server/v2/modules/isell-reader/isell-reader.errors";
import { parseOverview } from "../../server/v2/modules/isell-reader/isell-reader.overview-parser";
import { parseReceipts, parseSearch } from "../../server/v2/modules/isell-reader/isell-reader.parser";
import {
  FAKE_ISELL_BOOKING_ID,
  FAKE_ISELL_DOWN,
  FAKE_ISELL_HAY,
  FAKE_ISELL_LOCKED,
  FAKE_ISELL_OTHER,
  FAKE_ISELL_OTHER_TRADING_NAME,
  FAKE_ISELL_PASSWORD,
  FAKE_ISELL_TRADING_NAME,
  FAKE_ISELL_USER,
  startFakeIsell,
  type RecordedIsellRequest,
  type RunningFakeIsell,
} from "./fake-isell";

// The fake iSell, driven by the REAL reader client and parsers (loopback only, an ephemeral port).
let fake: RunningFakeIsell;
const client = (): IsellClient => new IsellClient({ config: { baseUrl: fake.url, allowLoopback: true, timeoutMs: 5_000 } });

beforeAll(async () => {
  fake = await startFakeIsell(0);
});
afterAll(async () => {
  await fake.close();
});

describe("fake iSell", () => {
  it("signs in the good login and shows the trading name", async () => {
    expect(await client().login(FAKE_ISELL_USER, FAKE_ISELL_PASSWORD)).toEqual({ tradingName: FAKE_ISELL_TRADING_NAME });
    expect(await client().login(FAKE_ISELL_OTHER, FAKE_ISELL_PASSWORD)).toEqual({ tradingName: FAKE_ISELL_OTHER_TRADING_NAME });
  });

  it("refuses a wrong password, a locked login and an outage with the reader's own error codes", async () => {
    await expect(client().login(FAKE_ISELL_USER, "nope")).rejects.toMatchObject({ code: "bad_login" });
    await expect(client().login("someone-else", FAKE_ISELL_PASSWORD)).rejects.toMatchObject({ code: "bad_login" });
    await expect(client().login(FAKE_ISELL_LOCKED, FAKE_ISELL_PASSWORD)).rejects.toMatchObject({ code: "locked" });
    await expect(client().login(FAKE_ISELL_DOWN, FAKE_ISELL_PASSWORD)).rejects.toMatchObject({ code: "http_5xx" });
  });

  it("serves the search, Overview and Receipts of the one invented booking to a signed-in client", async () => {
    const c = client();
    await c.login(FAKE_ISELL_USER, FAKE_ISELL_PASSWORD);
    const found = await c.search(FAKE_ISELL_HAY);
    expect(found.portfolioId).toBe(FAKE_ISELL_BOOKING_ID);
    const receipts = parseReceipts(await c.getReceiptsHtml(FAKE_ISELL_BOOKING_ID));
    expect(receipts.reference).toBe(FAKE_ISELL_HAY);
    expect(receipts.tradingName).toBe(FAKE_ISELL_TRADING_NAME);
    expect(receipts.receipts.length).toBeGreaterThan(0);
    const overview = parseOverview(await c.getOverviewHtml(FAKE_ISELL_BOOKING_ID));
    expect(overview.reference).toBe(FAKE_ISELL_HAY);
  });

  it("answers an unknown reference with the empty search page (not found), and an unknown id with 404", async () => {
    const c = client();
    await c.login(FAKE_ISELL_USER, FAKE_ISELL_PASSWORD);
    const none = await c.search("HAY-1999999");
    expect(none.portfolioId).toBeNull();
    expect(parseSearch(none.html, "HAY-1999999")).toEqual({ kind: "none" });
    await expect(c.getReceiptsHtml("99999999")).rejects.toBeInstanceOf(IsellReaderError);
  });

  it("sends a client without a session back to the login page (the reader then logs in again)", async () => {
    const res = await fetch(`${fake.url}/backoffice/boportfolios.pl?reference=HAY-1000001`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/extranet/login.pl");
  });

  it("records method, path and query KEY names only", async () => {
    const calls = (await (await fetch(`${fake.url}/__control/requests`)).json()) as RecordedIsellRequest[];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.some((r) => r.method === "POST" && r.path === "/extranet/login.pl")).toBe(true);
    const search = calls.find((r) => r.path === "/backoffice/boportfolios.pl" && r.queryKeys.includes("reference"));
    expect(search?.queryKeys).toEqual(expect.arrayContaining(["reference", "submit"]));
    expect(JSON.stringify(calls)).not.toContain(FAKE_ISELL_PASSWORD);
    expect(JSON.stringify(calls)).not.toContain(FAKE_ISELL_HAY);
  });
});
