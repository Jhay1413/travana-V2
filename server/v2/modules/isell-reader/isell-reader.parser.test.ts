import { describe, expect, it } from "vitest";
import { IsellReaderError } from "./isell-reader.errors";
import { fixture } from "./isell-reader.fixtures";
import { detectState, parseFooterTradingName, parseLoginPage, parseMoneyToPence, parseReceipts, parseSearch, parseUkDate } from "./isell-reader.parser";

function siteChanged(fn: () => unknown): IsellReaderError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(IsellReaderError);
    expect((err as IsellReaderError).code).toBe("site_changed");
    return err as IsellReaderError;
  }
  throw new Error("expected site_changed");
}

describe("money and dates", () => {
  it("parses pounds to pence", () => {
    expect(parseMoneyToPence("£1,320.40")).toBe(132040);
    expect(parseMoneyToPence("£0.00")).toBe(0);
    expect(parseMoneyToPence("-£5.00")).toBe(-500);
    expect(parseMoneyToPence("£3,120.00")).toBe(312000);
    expect(parseMoneyToPence("1320.40")).toBe(132040);
  });
  it("a single leading minus or brackets give negative pence", () => {
    expect(parseMoneyToPence("(£5.00)")).toBe(-500);
    expect(parseMoneyToPence("- £5.00")).toBe(-500);
  });
  it("refuses a double minus, a minus after the pound sign and brackets with a minus", () => {
    for (const bad of ["--£5.00", "-£-5.00", "£-5.00", "(-£5.00)", "-(£5.00)", "((£5.00))"]) expect(parseMoneyToPence(bad), bad).toBeNull();
  });
  it("refuses anything that is not money", () => {
    for (const bad of ["", "-", "abc", "£1.5", "£1,44.00x"]) expect(parseMoneyToPence(bad)).toBeNull();
  });
  it("parses UK dates, with or without a time, and refuses impossible ones", () => {
    expect(parseUkDate("11/09/2027")).toBe("2027-09-11");
    expect(parseUkDate("02/03/2026 09:15")).toBe("2026-03-02");
    expect(parseUkDate("31/02/2026")).toBeNull();
    expect(parseUkDate("2026-07-13")).toBeNull();
    expect(parseUkDate("")).toBeNull();
  });
});

describe("login page and states", () => {
  it("reads the form: hidden fields, field names, action path, submit", () => {
    const form = parseLoginPage(fixture("login-page.html"));
    expect(form.actionPath).toBe("/extranet/login.pl");
    expect(form.hidden).toEqual({ action: "login", clientcode: "TESTCODE", timezone: "", dateformat: "" });
    expect(form.usernameField).toBe("username");
    expect(form.passwordField).toBe("password");
    expect(form.submit).toEqual({ name: "submit", value: "Login" });
    expect(form.hasPasswordLoginLink).toBe(true);
  });
  it("throws site_changed when there is no password field", () => {
    siteChanged(() => parseLoginPage(fixture("login-mfa.html")));
  });
  it("detects every state", () => {
    expect(detectState(fixture("login-page.html"))).toBe("login_page");
    expect(detectState(fixture("login-refused.html"))).toBe("login_refused");
    expect(detectState(fixture("login-locked.html"))).toBe("locked");
    expect(detectState(fixture("login-mfa.html"))).toBe("mfa");
    expect(detectState(fixture("login-captcha.html"))).toBe("captcha");
    expect(detectState(fixture("after-login.html"))).toBe("logged_in");
    expect(detectState(fixture("receipts-single.html"))).toBe("logged_in");
    expect(detectState("<html><body><p>Hello</p></body></html>")).toBe("unknown");
  });
  it("learns the trading name from the footer", () => {
    expect(parseFooterTradingName(fixture("after-login.html"))).toBe("Test Travel Deals");
    expect(parseFooterTradingName(fixture("login-page.html"))).toBeNull();
  });
});

describe("search results", () => {
  it("one row", () => {
    expect(parseSearch(fixture("search-one.html"), "HAY-1000001")).toEqual({ kind: "one", bookingId: "10000001", reference: "HAY-1000001" });
  });
  it("two rows with the same reference are ambiguous", () => {
    expect(parseSearch(fixture("search-two.html"), "HAY-1000001")).toEqual({ kind: "many", bookingIds: ["10000001", "10000002"] });
  });
  it("no rows is none, and rows of another reference are none", () => {
    expect(parseSearch(fixture("search-none.html"), "HAY-1000001")).toEqual({ kind: "none" });
    expect(parseSearch(fixture("search-one.html"), "HAY-1000009")).toEqual({ kind: "none" });
  });
  it("matches the reference case-insensitively", () => {
    expect(parseSearch(fixture("search-one.html"), "hay-1000001").kind).toBe("one");
  });
  it("a page that is not a results page is site_changed", () => {
    siteChanged(() => parseSearch("<html><body><p>Something else</p></body></html>", "HAY-1000001"));
  });
});

describe("receipts page", () => {
  it("reads the header by label and one card receipt", () => {
    const page = parseReceipts(fixture("receipts-single.html"));
    expect(page).toMatchObject({
      reference: "HAY-1000001",
      bookedOn: "2026-03-02",
      departureDate: "2027-09-11",
      bookingStatus: "Changed",
      dueDate: "2027-08-10",
      balanceDuePence: 132040,
      tradingName: "Test Travel Deals",
      branch: "Test Travel Deals",
      refunds: [],
    });
    expect(page.receipts).toEqual([
      { id: "20000001", date: "2026-03-05", method: "Visa Debit", totalPence: 15000, cardFeePence: 0, unapportionedPence: 15000 },
    ]);
  });

  it("reads many receipts including direct debits, a card fee and a bank transfer", () => {
    const page = parseReceipts(fixture("receipts-many.html"));
    expect(page.receipts).toHaveLength(7);
    expect(page.receipts.filter((r) => r.method === "Direct Debit Subscription").map((r) => r.totalPence)).toEqual([19555, 19550, 19550, 19550]);
    expect(page.receipts.find((r) => r.id === "20000006")).toMatchObject({ cardFeePence: 3000, totalPence: 104000, method: "Mastercard Credit" });
    expect(page.receipts.find((r) => r.id === "20000007")).toMatchObject({ method: "Bank Transfer", totalPence: 26025 });
    expect(page.balanceDuePence).toBe(0);
  });

  it("never returns card data, names or raw HTML", () => {
    const page = parseReceipts(fixture("receipts-many.html"));
    const json = JSON.stringify(page);
    expect(json).not.toMatch(/\*{4,}|\d{2}\/30|\*000000|Test Customer|Test Agent|BACS|HAYDDR|<[a-z]/i);
    // The receipt's free-text Reference is not returned at all.
    for (const r of page.receipts) expect(Object.keys(r).sort()).toEqual(["cardFeePence", "date", "id", "method", "totalPence", "unapportionedPence"]);
  });

  it("reads a refund", () => {
    const page = parseReceipts(fixture("receipts-refund.html"));
    expect(page.refunds).toEqual([{ id: "20900001", date: "2026-06-17", method: "Visa Debit", amountPence: 5000 }]);
  });

  it("an empty receipts table is no receipts, not an error", () => {
    const page = parseReceipts(fixture("receipts-empty.html"));
    expect(page.receipts).toEqual([]);
    expect(page.bookingStatus).toBe("Open");
  });

  it("a renamed column header is site_changed and names the column, never the HTML", () => {
    const err = siteChanged(() => parseReceipts(fixture("receipts-layout-changed.html")));
    expect(err.detail).toBe("receipts column missing: Payment Method");
    expect(err.message).not.toMatch(/<|>/);
  });

  it("a missing header label is site_changed", () => {
    const html = fixture("receipts-single.html").replace("Balance Due", "Amount Outstanding");
    expect(siteChanged(() => parseReceipts(html)).detail).toBe("missing label: Balance Due");
  });

  it("a missing receipts table or refunds section is site_changed", () => {
    siteChanged(() => parseReceipts(fixture("receipts-single.html").replace("Portfolio Receipts", "Payments")));
    siteChanged(() => parseReceipts(fixture("receipts-single.html").replace("No refunds found.", "")));
  });

  it("an unreadable amount is site_changed", () => {
    siteChanged(() => parseReceipts(fixture("receipts-single.html").replace("£150.00</td><td width=\"10%\" align=\"right\">£0.00", "lots</td><td width=\"10%\" align=\"right\">£0.00")));
  });
  it("only whitelisted header labels are read (no customer, contact or consultant ever loaded)", () => {
    const html = fixture("receipts-single.html").replace("Test Customer", "Jane Realperson").replace("Test Agent", "Sam Staffmember");
    const json = JSON.stringify(parseReceipts(html));
    expect(json).not.toMatch(/Realperson|Staffmember/);
  });

  it("fails closed when the receipts heading has no table, even though a refunds section exists", () => {
    expect(siteChanged(() => parseReceipts(fixture("receipts-no-table-with-refunds.html"))).detail).toBe("receipts table not found");
  });

  it("a receipts section that says 'No receipts found.' is no receipts", () => {
    const html = fixture("receipts-single.html").replace(/<table cellspacing="0" cellpadding="0" width="100%" class="listtable" id=""><tbody><tr class="listheader">[\s\S]*?<\/tbody><\/table>/, "<p>No receipts found.</p>");
    expect(parseReceipts(html).receipts).toEqual([]);
  });

  it("a refunds heading followed by another section's table never takes that table: fails closed", () => {
    expect(siteChanged(() => parseReceipts(fixture("receipts-refunds-other-section.html"))).detail).toBe("refunds table not found");
  });

  it("a refunds table without an ID or an amount column is site_changed", () => {
    const noId = fixture("receipts-refund.html").replace('<td width="5%" align="center">ID</td><td width="30%" align="left">Reference</td><td width="7%" align="left">Date</td><td align="left">Payment Method</td><td width="10%" align="right">Total Value</td></tr><tr class="listrow" id="r20900001">', '<td width="30%" align="left">Reference</td><td width="7%" align="left">Date</td><td align="left">Payment Method</td><td width="10%" align="right">Total Value</td></tr><tr class="listrow" id="r20900001">');
    expect(siteChanged(() => parseReceipts(noId)).detail).toBe("refunds column missing: ID");
    const noAmount = fixture("receipts-refund.html").replace("<td width=\"10%\" align=\"right\">Total Value</td></tr><tr class=\"listrow\" id=\"r20900001\">", "</tr><tr class=\"listrow\" id=\"r20900001\">");
    expect(siteChanged(() => parseReceipts(noAmount)).detail).toBe("refunds column missing: amount");
  });

  it("an unreadable refund amount is site_changed", () => {
    siteChanged(() => parseReceipts(fixture("receipts-refund.html").replace("£50.00", "fifty")));
  });

  it("a negative receipt amount is returned as negative pence (flagged later, never a payment)", () => {
    const html = fixture("receipts-single.html").replace("£150.00</td><td width=\"10%\" align=\"right\">£0.00", "-£150.00</td><td width=\"10%\" align=\"right\">£0.00");
    expect(parseReceipts(html).receipts[0].totalPence).toBe(-15000);
  });
});

describe("iSell's Access Blocked page (seen live 21 Dec 2026)", () => {
  it("is no_access, never a changed site, wherever it appears", () => {
    const html = fixture("access-blocked.html");
    for (const read of [() => parseSearch(html, "HAY-1000001"), () => parseReceipts(html)]) {
      try {
        read();
        throw new Error("expected a throw");
      } catch (err) {
        expect(err).toBeInstanceOf(IsellReaderError);
        expect((err as IsellReaderError).code).toBe("no_access");
      }
    }
  });

  it("an ordinary search page that merely mentions blocking is not mistaken for it", () => {
    expect(() => parseSearch(fixture("search-one.html"), "HAY-1000001")).not.toThrow();
  });
});
