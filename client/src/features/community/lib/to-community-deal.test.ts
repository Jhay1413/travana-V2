import { describe, expect, it } from "vitest";
import { defaultQuoteFormValues, type QuoteFormValues } from "@/features/quote/types";
import {
  EMPTY_DEAL_NAMES,
  airportLabel,
  dealTitle,
  httpsDealUrl,
  pricePerPerson,
  dealLinkDropped,
  sanitiseDealFinderValues,
  toCommunityDeal,
  toDealFinderPostBody,
  type DealNames,
} from "./to-community-deal";

const values = (patch: Partial<QuoteFormValues> = {}): QuoteFormValues => ({ ...defaultQuoteFormValues, ...patch }) as QuoteFormValues;
const names = (patch: Partial<DealNames> = {}): DealNames => ({ ...EMPTY_DEAL_NAMES, ...patch });

describe("pricePerPerson", () => {
  it("divides the total by adults plus children", () => {
    expect(pricePerPerson(2400, 2, 2)).toBe(600);
    expect(pricePerPerson(1000, 3, 0)).toBe(333.33);
  });
  it("is null with no price or nobody travelling", () => {
    expect(pricePerPerson(0, 2, 0)).toBeNull();
    expect(pricePerPerson("", 2, 0)).toBeNull();
    expect(pricePerPerson(900, 0, 0)).toBeNull();
  });
});

describe("toCommunityDeal", () => {
  it("stores the price per person with basis pp in GBP", () => {
    const deal = toCommunityDeal(values({ price: 2598, passengersAdults: 2, passengersChildren: 0 }), names(), "Package Holiday");
    expect(deal.price).toBe(1299);
    expect(deal.priceBasis).toBe("pp");
    expect(deal.currency).toBe("GBP");
  });

  it("has no basis when there is no price", () => {
    const deal = toCommunityDeal(values({ price: 0 }), names(), "Package Holiday");
    expect(deal.price).toBeNull();
    expect(deal.priceBasis).toBeNull();
  });

  it("uses the accommodation name for a package holiday, with the resort after the destination", () => {
    const deal = toCommunityDeal(
      values({ quoteTitle: "" }),
      names({ accommodation: "Iberostar Selection", destination: "Majorca", resort: "Alcudia", country: "Spain" }),
      "Package Holiday",
    );
    expect(deal.hotelName).toBe("Iberostar Selection");
    expect(deal.destination).toBe("Majorca, Alcudia");
    expect(deal.country).toBe("Spain");
    expect(deal.title).toBe("Iberostar Selection, Majorca, Alcudia");
  });

  it("uses the lodge name for a Hot Tub Break", () => {
    const deal = toCommunityDeal(values(), names({ lodge: "Lakeside Lodge 4", accommodation: "ignored" }), "Hot Tub Break");
    expect(deal.hotelName).toBe("Lakeside Lodge 4");
  });

  it("uses the ship name for a cruise", () => {
    const deal = toCommunityDeal(values({ shipName: "Wonder of the Seas" }), names({ accommodation: "ignored" }), "Cruise Package");
    expect(deal.hotelName).toBe("Wonder of the Seas");
  });

  it("prefers the typed title", () => {
    const deal = toCommunityDeal(values({ quoteTitle: "  Bahia Principe Explore  " }), names({ accommodation: "Other" }), "Package Holiday");
    expect(deal.title).toBe("Bahia Principe Explore");
  });

  it("carries operator, airport, board, nights and travel date", () => {
    const deal = toCommunityDeal(
      values({ nights: 7, travelDate: "2027-03-14" }),
      names({ tourOperator: "TUI", departureAirport: "Manchester (MAN)", boardBasis: "All Inclusive" }),
      "Package Holiday",
    );
    expect(deal).toMatchObject({ tourOperator: "TUI", departureAirport: "Manchester (MAN)", boardBasis: "All Inclusive", nights: 7, travelDate: "2027-03-14", subtitle: null, hashtags: [] });
  });

  it("leaves nights out for Flight Only and ignores a travel date that is not a calendar day", () => {
    const deal = toCommunityDeal(values({ nights: 7, travelDate: "14/03/2027" }), names(), "Flight Only");
    expect(deal.nights).toBeNull();
    expect(deal.travelDate).toBeNull();
  });
});

describe("httpsDealUrl", () => {
  it("keeps an https link", () => {
    expect(httpsDealUrl(" https://example.com/deal?id=1 ")).toBe("https://example.com/deal?id=1");
  });
  it("drops http, javascript, data and junk", () => {
    expect(httpsDealUrl("http://example.com")).toBeNull();
    expect(httpsDealUrl("javascript:alert(1)")).toBeNull();
    expect(httpsDealUrl("data:text/html,hi")).toBeNull();
    expect(httpsDealUrl("not a url")).toBeNull();
    expect(httpsDealUrl("")).toBeNull();
  });
  it("is what the deal's dealUrl uses", () => {
    expect(toCommunityDeal(values({ quoteLink: "http://insecure.example" }), names(), null).dealUrl).toBeNull();
    expect(toCommunityDeal(values({ quoteLink: "https://secure.example" }), names(), null).dealUrl).toBe("https://secure.example");
  });
});

describe("small helpers", () => {
  it("writes an airport as Name (CODE)", () => {
    expect(airportLabel("Manchester", "MAN")).toBe("Manchester (MAN)");
    expect(airportLabel("Manchester", "")).toBe("Manchester");
    expect(airportLabel("", "MAN")).toBeNull();
  });
  it("builds a title from hotel and destination only when none was typed", () => {
    expect(dealTitle("", "Hotel", "Dest")).toBe("Hotel, Dest");
    expect(dealTitle("", null, null)).toBe("");
  });
});

describe("toDealFinderPostBody", () => {
  it("sends the ordered images and the whole form", () => {
    const form = values({ quoteTitle: "A deal" });
    const body = toDealFinderPostBody(form, names(), "Package Holiday", ["/api/v2/files/img?key=a", "https://x.test/b.jpg"]);
    expect(body.images).toEqual(["/api/v2/files/img?key=a", "https://x.test/b.jpg"]);
    expect(body.formValues).toBe(form);
    expect(body.deal.title).toBe("A deal");
  });
});

describe("title length and dropped link", () => {
  it("caps the title at 200 characters", () => {
    expect(toCommunityDeal(values({ quoteTitle: "x".repeat(300) }), names(), null).title).toHaveLength(200);
  });

  it("says when a link is dropped for not being https", () => {
    expect(dealLinkDropped("http://example.com")).toBe(true);
    expect(dealLinkDropped("https://example.com")).toBe(false);
    expect(dealLinkDropped("")).toBe(false);
  });
});

describe("sanitiseDealFinderValues", () => {
  it("zeroes the hidden money fields and drops extras outside the package", () => {
    const dirty = values({
      discount: 50,
      serviceCharge: 20,
      commission: 99,
      transfers: [
        { isIncludedInPackage: true, commission: 5, cost: 10 },
        { isIncludedInPackage: false, commission: 7, cost: 40 },
      ],
    } as unknown as Partial<QuoteFormValues>);
    const clean = sanitiseDealFinderValues(dirty);
    expect(clean).toMatchObject({ discount: 0, serviceCharge: 0, commission: 0 });
    expect(clean.transfers).toHaveLength(1);
    expect(clean.transfers[0].commission).toBe(0);
  });

  it("leaves the price and other fields alone", () => {
    const clean = sanitiseDealFinderValues(values({ price: 1200, quoteTitle: "Keep" }));
    expect(clean.price).toBe(1200);
    expect(clean.quoteTitle).toBe("Keep");
    expect(clean.carHires).toEqual([]);
  });
});

describe("the Community card fields", () => {
  it("sends blanks as null and the holiday type name", () => {
    const deal = toCommunityDeal(values(), names(), "Package Holiday");
    expect(deal).toMatchObject({ hook: null, caption: null, whoFor: null, holidayType: "Package Holiday" });
  });

  it("sends the hook, caption and who it's for, trimmed and capped", () => {
    const deal = toCommunityDeal(values(), names(), "Cruise Package", { hook: " Price drop ", caption: "x".repeat(600), whoFor: "Couples" });
    expect(deal.hook).toBe("Price drop");
    expect(deal.caption).toHaveLength(500);
    expect(deal.whoFor).toBe("Couples");
  });

  it("drops a who-it's-for value that is not one of the four", () => {
    expect(toCommunityDeal(values(), names(), null, { hook: "", caption: "", whoFor: "Stags" }).whoFor).toBeNull();
    expect(toCommunityDeal(values(), names(), null).holidayType).toBeNull();
  });

  it("puts the card in the request body", () => {
    const body = toDealFinderPostBody(values(), names(), "Package Holiday", [], { hook: "Hot deal", caption: "", whoFor: "" });
    expect(body.deal.hook).toBe("Hot deal");
  });
});
