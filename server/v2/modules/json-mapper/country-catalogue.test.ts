import { describe, expect, it } from "vitest";
import { auditCatalogueKeys, resolveCountryName } from "./country-catalogue";

describe("resolveCountryName", () => {
  it.each([
    "USA", "United Kingdom", "United Arab Emirates", "Czech Republic", "Turkey", "Cape Verde", "St Lucia",
    "Maldives", "Dominican Republic", "Sri Lanka", "New Zealand", "Netherlands", "Ireland", "Vietnam",
    "Philippines", "Spain", "Jersey", "Isle of Man", "Puerto Rico", "Curacao", "Reunion", "St Kitts and Nevis",
    "Antigua and Barbuda", "South Africa", "South Korea",
  ])("recognises canonical %s as exact", (name) => {
    expect(resolveCountryName(name)).toMatchObject({ canonical: name, via: "exact" });
  });

  it.each([
    ["United States", "USA"], ["United States of America", "USA"], ["US", "USA"], ["America", "USA"],
    ["UK", "United Kingdom"], ["Great Britain", "United Kingdom"], ["Britain", "United Kingdom"], ["England", "United Kingdom"],
    ["Scotland", "United Kingdom"], ["Wales", "United Kingdom"], ["Northern Ireland", "United Kingdom"],
    ["UAE", "United Arab Emirates"],
    ["Maldive", "Maldives"], ["The Maldives", "Maldives"],
    ["Türkiye", "Turkey"], ["Turkiye", "Turkey"], ["Czechia", "Czech Republic"],
    ["Holland", "Netherlands"], ["The Netherlands", "Netherlands"],
    ["Republic of Ireland", "Ireland"], ["Eire", "Ireland"],
    ["Cabo Verde", "Cape Verde"], ["Viet Nam", "Vietnam"],
    ["The Bahamas", "Bahamas"], ["The Gambia", "Gambia"], ["Sint Maarten", "St Maarten"],
  ])("maps alias %s to %s", (raw, canonical) => {
    expect(resolveCountryName(raw)).toMatchObject({ canonical, via: "alias" });
  });

  it.each([
    ["Balearics", "Spain"], ["Balearic Islands", "Spain"], ["Canary Islands", "Spain"], ["Canaries", "Spain"],
    ["Algarve", "Portugal"], ["Madeira", "Portugal"], ["Dubai", "United Arab Emirates"],
    ["Abu Dhabi", "United Arab Emirates"], ["Monte Carlo", "Monaco"], ["Crete", "Greece"], ["Greek Islands", "Greece"],
    ["Sicily", "Italy"], ["Sardinia", "Italy"], ["Bali", "Indonesia"], ["Zanzibar", "Tanzania"],
  ])("maps region %s to %s", (raw, canonical) => {
    expect(resolveCountryName(raw)).toMatchObject({ canonical, via: "region" });
  });

  it("lookupNames lists the canonical name first, then aliases", () => {
    const r = resolveCountryName("United States of America");
    expect(r?.lookupNames[0]).toBe("USA");
    expect(r?.lookupNames).toEqual(expect.arrayContaining(["United States", "United States of America", "US"]));
    expect(resolveCountryName("Canary Islands")?.lookupNames[0]).toBe("Spain");
  });

  it("ignores case, extra whitespace, diacritics and trailing punctuation", () => {
    expect(resolveCountryName("  sPaIn  ")?.canonical).toBe("Spain");
    expect(resolveCountryName("united   states\tof  america")?.canonical).toBe("USA");
    expect(resolveCountryName("Spain.")?.canonical).toBe("Spain");
    expect(resolveCountryName("Greece,")?.canonical).toBe("Greece");
    expect(resolveCountryName("Curaçao")?.canonical).toBe("Curacao");
    expect(resolveCountryName("Réunion")?.canonical).toBe("Reunion");
    expect(resolveCountryName("U.S.A.")?.canonical).toBe("USA");
  });

  it.each(["Booking", "Confirmation", "Results", "Search", "Terminal", "Trade", "French", "Barcelona", "Times Square", "Man", "Rome", "Phuket", ""])(
    "rejects %j",
    (junk) => {
      expect(resolveCountryName(junk)).toBeNull();
    },
  );

  it("rejects whitespace-only and over-long input", () => {
    expect(resolveCountryName("   ")).toBeNull();
    expect(
      resolveCountryName("United States of America. Room type and occupancy arrangements should be confirmed at booking."),
    ).toBeNull();
  });

  it("returns null for ambiguous inputs so they fall to the AI", () => {
    expect(resolveCountryName("Macedonia")).toBeNull();
    expect(resolveCountryName("Emirates")).toBeNull();
    expect(resolveCountryName("Lapland")).toBeNull();
    expect(resolveCountryName("North Macedonia")?.canonical).toBe("North Macedonia");
    expect(resolveCountryName("Georgia")?.canonical).toBe("Georgia");
  });

  it("normalises hyphens, 'saint', quotes and trailing bracketed suffixes", () => {
    expect(resolveCountryName("Spain (Mainland)")?.canonical).toBe("Spain");
    expect(resolveCountryName('"Spain"')?.canonical).toBe("Spain");
    expect(resolveCountryName("'Spain'")?.canonical).toBe("Spain");
    expect(resolveCountryName("Saint-Martin")?.canonical).toBe("St Maarten");
    expect(resolveCountryName("Saint Kitts and Nevis")?.canonical).toBe("St Kitts and Nevis");
    expect(resolveCountryName("Saint Lucia")?.canonical).toBe("St Lucia");
    expect(resolveCountryName("Guinea-Bissau")?.canonical).toBe("Guinea-Bissau");
    expect(resolveCountryName("Timor-Leste")?.canonical).toBe("Timor-Leste");
    expect(resolveCountryName("Zanzibar, Tanzania")).toBeNull();
  });

  it("has no duplicate keys and no alias/region key shadowing another country", () => {
    expect(auditCatalogueKeys()).toEqual([]);
  });

  it("orders lookupNames: canonical, then the input as typed, then other aliases", () => {
    const r = resolveCountryName("England");
    expect(r?.lookupNames.slice(0, 2)).toEqual(["United Kingdom", "England"]);
    expect(r?.lookupNames).toEqual(expect.arrayContaining(["Scotland", "UK"]));
    expect(new Set(r?.lookupNames.map((n) => n.toLowerCase())).size).toBe(r?.lookupNames.length);
  });

  it("never puts region text in lookupNames", () => {
    const r = resolveCountryName("Canary Islands");
    expect(r?.lookupNames[0]).toBe("Spain");
    expect(r?.lookupNames.map((n) => n.toLowerCase())).not.toContain("canary islands");
  });

  it("does no substring matching", () => {
    expect(resolveCountryName("Oman")?.canonical).toBe("Oman");
    expect(resolveCountryName("Roman")).toBeNull();
    expect(resolveCountryName("Spain and Portugal")).toBeNull();
  });
});
