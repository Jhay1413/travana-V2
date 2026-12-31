import { describe, expect, it } from "vitest";
import { IsellReaderError } from "./isell-reader.errors";
import { fixture } from "./isell-reader.fixtures";
import { parseOverview, parseOverviewMoney, redactElementText } from "./isell-reader.overview-parser";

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

describe("parseOverview: package with two flights and three passengers", () => {
  const o = parseOverview(fixture("overview-package.html"));

  it("reads the header", () => {
    expect(o).toMatchObject({
      reference: "HAY-1000001",
      bookedOn: "2026-03-05",
      departureDate: "2027-09-11",
      bookingStatus: "Confirmed",
      dueDate: "2027-07-12",
      balanceDuePence: 120000,
      tradingName: "Test Travel Deals",
      branch: "Test Travel Deals",
    });
  });

  it("reads the financial details in pence (the first Outstanding wins)", () => {
    expect(o.financials).toEqual({
      holidayPrice: 240000,
      supplements: 0,
      totalCost: 240000,
      totalDue: 240000,
      dueToSuppliers: 210000,
      vat: 0,
      totalPaid: 120000,
      outstanding: 120000,
      profit: 30000,
      refund: 0,
    });
  });

  it("reads the passengers: title, names, date of birth, type, lead and contact details", () => {
    expect(o.passengers).toHaveLength(3);
    expect(o.passengers[0]).toEqual({
      title: "Mr",
      firstName: "Test",
      lastName: "Customer",
      dateOfBirth: "1985-02-01",
      type: "adult",
      lead: true,
      telephone: "01632 960001",
      mobile: "07700 900001",
      email: "test.customer@example.test",
    });
    expect(o.passengers[1]).toMatchObject({ title: "Mrs", firstName: "Test", lastName: "Spouse", lead: false, telephone: null, mobile: null, email: null });
    expect(o.passengers[2]).toMatchObject({ title: "Miss", firstName: "Test", lastName: "Child", dateOfBirth: "2016-06-05", type: "child", lead: false });
  });

  it("reads the package element with its hotel, room, board and both flights", () => {
    expect(o.elements).toHaveLength(1);
    const el = o.elements[0];
    if (el.kind === "unknown") throw new Error("not unknown");
    expect(el).toMatchObject({
      kind: "accommodation",
      typeLabel: "Package",
      title: "Flight/Hotel Package",
      supplier: "Test Operator Holidays Limited",
      supplierReference: "5550001",
      operatorReference: "7770001",
      pax: 3,
      nettPence: 210000,
      grossPence: 240000,
      fromDate: "2027-09-11",
      hotelName: "Hotel Test Sol (adults and families)",
      resort: "Test Resort",
      nights: 7,
      roomType: "TST01 - Test Double Room",
      boardBasis: "All Inclusive",
      transfersIncluded: false,
      description: null,
    });
    expect(el.flights).toEqual([
      { flightNumber: "1001", departureAirport: "LGW", departureDateTime: "2027-09-11T06:50", arrivalAirport: "PMI", arrivalDateTime: "2027-09-11T10:35" },
      { flightNumber: "1002", departureAirport: "PMI", departureDateTime: "2027-09-18T11:20", arrivalAirport: "LGW", arrivalDateTime: "2027-09-18T13:05" },
    ]);
  });

  it("takes the element's own Gross Price, never a sub-item's", () => {
    const el = o.elements[0];
    if (el.kind === "unknown") throw new Error("not unknown");
    expect(el.grossPence).toBe(240000);
  });

  it("is deterministic", () => {
    expect(parseOverview(fixture("overview-package.html"))).toEqual(o);
  });
});

describe("parseOverview: other holiday shapes", () => {
  it("hotel only plus a transfer", () => {
    const o = parseOverview(fixture("overview-hotel-only.html"));
    expect(o.elements.map((e) => e.kind)).toEqual(["accommodation", "transfer"]);
    const hotel = o.elements[0];
    if (hotel.kind === "unknown") throw new Error("not unknown");
    expect(hotel).toMatchObject({ hotelName: "Hotel Test Mar", transfersIncluded: true, flights: [], nights: 7 });
    const transfer = o.elements[1];
    if (transfer.kind === "unknown") throw new Error("not unknown");
    expect(transfer).toMatchObject({ supplier: "Test Transfers Limited", description: "Return airport transfer", hotelName: null });
  });

  it("flight only", () => {
    const o = parseOverview(fixture("overview-flight-only.html"));
    expect(o.passengers).toHaveLength(2);
    expect(o.balanceDuePence).toBe(0);
    expect(o.financials.totalCost).toBe(90000);
    expect(o.elements).toHaveLength(1);
    const el = o.elements[0];
    if (el.kind === "unknown") throw new Error("not unknown");
    expect(el.kind).toBe("flight");
    expect(el.flights).toHaveLength(2);
    expect(el.hotelName).toBeNull();
  });

  it("a lead without any phone", () => {
    const o = parseOverview(fixture("overview-no-lead-phone.html"));
    const lead = o.passengers.find((p) => p.lead);
    expect(lead).toMatchObject({ telephone: null, mobile: null, email: "test.customer@example.test" });
  });

  it("a cancelled booking is still read (the service refuses it)", () => {
    expect(parseOverview(fixture("overview-cancelled.html")).bookingStatus).toBe("Cancelled");
  });

  it("a missing due date is null", () => {
    expect(parseOverview(fixture("overview-no-due-date.html")).dueDate).toBeNull();
  });
});

describe("parseOverview: an element it cannot read", () => {
  const o = parseOverview(fixture("overview-unknown-element.html"));

  it("keeps the good element and returns the other as unknown", () => {
    expect(o.elements.map((e) => e.kind)).toEqual(["accommodation", "unknown"]);
  });

  it("the unknown text holds no passenger name, date of birth, phone or email", () => {
    const unknown = o.elements[1];
    if (unknown.kind !== "unknown") throw new Error("expected unknown");
    for (const forbidden of ["Test Customer", "Customer", "Spouse", "Child", "01/02/1985", "05/06/2016", "07700", "960001", "test.customer@example.test", "example.test"]) {
      expect(unknown.text, forbidden).not.toContain(forbidden);
    }
    // What the AI needs is still there: the reference, supplier, itinerary text and money.
    expect(unknown.text).toContain("Excursion Limited");
    expect(unknown.text).toContain("on 20/09/2027");
    expect(unknown.text).toContain("£800.00");
  });
});

describe("parseOverview: fails closed", () => {
  it("a missing core header label is site_changed", () => {
    expect(siteChanged(() => parseOverview(fixture("overview-layout-changed.html"))).detail).toContain("Balance Due");
  });
  it("no elements section is site_changed", () => {
    siteChanged(() => parseOverview(fixture("overview-no-elements-section.html")));
  });
  it("no passenger section is site_changed", () => {
    siteChanged(() => parseOverview(fixture("overview-no-passenger-section.html")));
  });
  it("a page that is not an overview is site_changed", () => {
    siteChanged(() => parseOverview(fixture("receipts-single.html")));
    siteChanged(() => parseOverview("<html><body>nothing</body></html>"));
  });
  it("a passenger type or lead flag it does not know is site_changed", () => {
    siteChanged(() => parseOverview(fixture("overview-package.html").replace("<td>Child</td>", "<td>Pensioner</td>")));
    siteChanged(() => parseOverview(fixture("overview-package.html").replace("<td>Yes</td>", "<td>Maybe</td>")));
  });
  it("a missing passenger column is site_changed", () => {
    siteChanged(() => parseOverview(fixture("overview-package.html").replace("<td>Date of Birth</td>", "<td>Born</td>")));
  });
  it("never puts page text in an error", () => {
    const err = siteChanged(() => parseOverview(fixture("overview-layout-changed.html")));
    expect(`${err.message} ${err.detail}`).not.toContain("Test Customer");
  });
});

describe("parseOverview: an unreadable element becomes unknown, not an error", () => {
  it("a flight leg it cannot read", () => {
    const html = fixture("overview-package.html").replace("11/09/2027 - London Gatwick (LGW), 06:50", "sometime in the morning");
    const o = parseOverview(html);
    expect(o.elements[0].kind).toBe("unknown");
  });
  it("a detail block with no known labels", () => {
    const html = fixture("overview-package.html").replace(/<td>Booking Reference<\/td>/, "<td>Ref</td>").replace(/<td>Operator Reference<\/td>/, "<td>Op</td>").replace(/<td>Gross Price<\/td>/g, "<td>Price</td>");
    expect(parseOverview(html).elements[0].kind).toBe("unknown");
  });
});

describe("redactElementText", () => {
  const people = [{ title: "Mr", firstName: "Test", lastName: "Customer", dateOfBirth: "1985-02-01", type: "adult" as const, lead: true, telephone: null, mobile: null, email: null }];
  it("removes names, the passenger's date of birth, emails and phone numbers but keeps other dates", () => {
    const out = redactElementText("Mr Test Customer born 01/02/1985, flying 11/09/2027, mail a.b@example.test, call 07700 900001 or +44 7700 900002", people);
    expect(out).toBe("Mr [name] [name] born [dob], flying 11/09/2027, mail [email], call [phone] or [phone]");
  });
  it("keeps short numbers and money", () => {
    expect(redactElementText("7 nights £1,200.00 ref 5550001", people)).toBe("7 nights £1,200.00 ref 5550001");
  });
});

describe("Access Blocked on the overview page", () => {
  it("is no_access", () => {
    expect(() => parseOverview(fixture("access-blocked.html"))).toThrow(IsellReaderError);
    try {
      parseOverview(fixture("access-blocked.html"));
    } catch (err) {
      expect((err as IsellReaderError).code).toBe("no_access");
    }
  });
});

describe("parseOverview: a cruise (live page structure, synthetic values)", () => {
  const o = parseOverview(fixture("overview-cruise.html"));
  const kinds = o.elements.map((e) => e.kind);

  it("reads hotel, cruise, hotel in page order, each by its first-cell label", () => {
    expect(kinds).toEqual(["accommodation", "cruise", "accommodation"]);
    expect(o.elements.map((e) => (e.kind === "unknown" ? null : e.typeLabel))).toEqual(["Hotel", "Cruise", "Hotel"]);
  });

  it("reads the cruise's name, nights, ship, ports and dates", () => {
    const c = o.elements[1];
    if (c.kind !== "cruise") throw new Error("cruise expected");
    expect(c.supplier).toBe("Test Cruises Ltd");
    expect(c.supplierReference).toBe("5550010");
    expect(c.grossPence).toBe(250900);
    expect(c.nights).toBe(7);
    expect(c.fromDate).toBe("2027-05-11");
    expect(c.cruise).toMatchObject({
      name: "7 Night Test Islands Cruise",
      nights: 7,
      ship: "Test Voyager of the Seas",
      embarkationPort: "Test Port",
      embarkationDate: "2027-05-11",
      disembarkationPort: "Test Port",
      disembarkationDate: "2027-05-18",
      cabinNumber: "9999",
      cabinType: "Test Balcony Stateroom",
      cabinGrade: "1B",
      bedding: "Twin",
    });
  });

  it("reads the itinerary days in order (a port or Cruising)", () => {
    const c = o.elements[1];
    if (c.kind !== "cruise") throw new Error("cruise expected");
    expect(c.cruise?.itinerary).toHaveLength(8);
    expect(c.cruise?.itinerary.slice(0, 3)).toEqual([
      { day: 1, text: "Test Port" },
      { day: 2, text: "Cruising" },
      { day: 3, text: "Test Island" },
    ]);
  });

  it("reads the hotels with the live labels: Accommodation Name, Checkin / Checkout, Number of nights", () => {
    const pre = o.elements[0];
    if (pre.kind !== "accommodation") throw new Error("hotel expected");
    expect(pre).toMatchObject({ hotelName: "Hotel Test Puerto", resort: "Test Port", nights: 2, roomType: "Test Double Room", boardBasis: "Bed and Breakfast", checkIn: "2027-05-09T15:00", checkOut: "2027-05-11T11:00", fromDate: "2027-05-09", supplier: "Test Beds Limited", supplierReference: "5550011" });
    const post = o.elements[2];
    if (post.kind !== "accommodation") throw new Error("hotel expected");
    expect(post.checkIn).toBe("2027-05-18T15:00");
  });

  it("never carries a passenger name or date of birth out of an element", () => {
    const text = JSON.stringify(o.elements);
    for (const forbidden of ["Test Customer", "Test Spouse", "1985", "1986"]) expect(text).not.toContain(forbidden);
  });
});

describe("parseOverview: a hot tub break (a hotel element with a lodge's name)", () => {
  const o = parseOverview(fixture("overview-hot-tub.html"));
  it("is one accommodation element, no flights, self catering", () => {
    expect(o.elements).toHaveLength(1);
    const h = o.elements[0];
    if (h.kind !== "accommodation") throw new Error("hotel expected");
    expect(h).toMatchObject({ hotelName: "Test Lodge Lumiere", resort: "Testfield", roomType: "Test Lodge Lumiere", boardBasis: "Self Catering", nights: 4, checkIn: "2027-06-14T15:00", checkOut: "2027-06-18T10:00", supplier: "Test Lodge Holidays Ltd" });
    expect(h.flights).toEqual([]);
  });
});

describe("parseOverview: a cruise that is only partly readable", () => {
  it("unreadable embarkation text is a cruise with null dates (still a cruise), nights from the title, never a hotel's", () => {
    const parsed = parseOverview(fixture("overview-cruise.html").replace("Test Port 11/05/2027", "no port or date here"));
    const c = parsed.elements[1];
    if (c.kind !== "cruise") throw new Error("cruise expected");
    expect(c.cruise).toMatchObject({ embarkationDate: null, embarkationPort: "no port or date here", nights: 7 });
    expect(parsed.elements[0].kind).toBe("accommodation");
  });

  it("with no night count in the title the nights are the days between embarkation and disembarkation", () => {
    const parsed = parseOverview(fixture("overview-cruise.html").replace("7 Night Test Islands Cruise on the ship", "Test Islands Cruise on the ship"));
    const c = parsed.elements[1];
    if (c.kind !== "cruise") throw new Error("cruise expected");
    expect(c.nights).toBe(7);
  });

  it("with neither, the nights are null (a hotel's 2 nights are never used)", () => {
    const parsed = parseOverview(fixture("overview-cruise.html").replace("7 Night Test Islands Cruise on the ship", "Test Islands Cruise on the ship").replace("Test Port 18/05/2027 05:00", "nothing"));
    const c = parsed.elements[1];
    if (c.kind !== "cruise") throw new Error("cruise expected");
    expect(c.nights).toBeNull();
  });

  it("a cruise element that fails for another reason (unreadable money) is unknown, and its text still says it is a cruise", () => {
    const parsed = parseOverview(fixture("overview-cruise.html").replace('<span id="transfers:6000102-gross" class="grossprice">£2,509.00</span>', '<span id="transfers:6000102-gross" class="grossprice">not money</span>'));
    const c = parsed.elements[1];
    expect(c.kind).toBe("unknown");
    if (c.kind === "unknown") expect(c.text).toMatch(/Cruise/);
  });
});

describe("parseOverviewMoney", () => {
  it("reads Total Cost and Profit with the reference and trading name", () => {
    expect(parseOverviewMoney(fixture("overview-package.html"))).toEqual({ reference: "HAY-1000001", tradingName: "Test Travel Deals", totalCostPence: 240000, profitPence: 30000 });
  });

  it("reads a negative profit, and gives null for a missing or unreadable figure", () => {
    const html = fixture("overview-package.html");
    expect(parseOverviewMoney(html.replace(">£300.00</td></tr></tbody></table><h3>Passenger", ">-£12.50</td></tr></tbody></table><h3>Passenger")).profitPence).toBe(-1250);
    expect(parseOverviewMoney(html.replace(">Profit</td>", ">Margin</td>")).profitPence).toBeNull();
    expect(parseOverviewMoney(html.replace(">£2,400.00</td>\n<td class=\"detailslabel\">VAT", ">n/a</td>\n<td class=\"detailslabel\">VAT")).profitPence).toBe(30000);
  });
});
