import { describe, expect, it } from "vitest";
import { capImportedUrls, imageLimitNote, overImageLimit, quoteFormVariantRules, withoutHiddenSections } from "./form-variant";
import { quoteSectionsFor } from "./quote-form-sections";

describe("quoteFormVariantRules", () => {
  it("changes nothing for the staff quote form", () => {
    const rules = quoteFormVariantRules("quote", false);
    expect(rules).toMatchObject({ socialPost: false, priceOnlyCostings: false, showLeadSource: true, showProfitFooter: true, showFooterChecks: true });
    expect(rules.hiddenSections.size).toBe(0);
  });

  it("keeps the social-quote form a social post and otherwise unchanged", () => {
    expect(quoteFormVariantRules(undefined, true)).toMatchObject({ socialPost: true, showLeadSource: true, showProfitFooter: true, showFooterChecks: true });
  });

  it("makes the deal-finder form a social post that hides what only an agency needs", () => {
    const rules = quoteFormVariantRules("deal-finder", false);
    expect(rules).toMatchObject({ socialPost: true, priceOnlyCostings: true, showLeadSource: false, showProfitFooter: false, showFooterChecks: false });
    expect([...rules.hiddenSections].sort()).toEqual(["extras", "tags"]);
  });
});

describe("withoutHiddenSections", () => {
  it("leaves every section for the staff form", () => {
    const all = quoteSectionsFor("package");
    expect(withoutHiddenSections(all, quoteFormVariantRules("quote", false).hiddenSections)).toBe(all);
  });

  it("drops extras and tags but keeps the price (costings) for a deal finder", () => {
    for (const kind of ["package", "hot-tub", "cruise", "hotel-only", "flight-only"] as const) {
      const keys = withoutHiddenSections(quoteSectionsFor(kind), quoteFormVariantRules("deal-finder", false).hiddenSections).map((s) => s.key);
      expect(keys).not.toContain("extras");
      expect(keys).not.toContain("tags");
      expect(keys).toContain("costings");
      expect(keys).toContain("images");
    }
  });
});

describe("photo limit", () => {
  it("is 10 for the deal finder and unlimited otherwise", () => {
    expect(quoteFormVariantRules("deal-finder", false).maxImages).toBe(10);
    expect(quoteFormVariantRules("quote", false).maxImages).toBeNull();
    expect(quoteFormVariantRules(undefined, true).maxImages).toBeNull();
  });

  it("keeps the first photos of an import, counting the ones already held", () => {
    const urls = Array.from({ length: 25 }, (_, i) => `https://x.test/${i}.jpg`);
    const capped = capImportedUrls(urls, 0, 10);
    expect(capped.urls).toEqual(urls.slice(0, 10));
    expect(capped.dropped).toBe(15);
    expect(capImportedUrls(urls, 4, 10).urls).toHaveLength(6);
    expect(capImportedUrls(urls, 12, 10)).toEqual({ urls: [], dropped: 25 });
  });

  it("does not touch an import with no limit or under it", () => {
    const urls = ["a", "b"];
    expect(capImportedUrls(urls, 0, null)).toEqual({ urls, dropped: 0 });
    expect(capImportedUrls(urls, 0, 10)).toEqual({ urls, dropped: 0 });
  });

  it("flags a submit over the limit and words the note", () => {
    expect(overImageLimit(11, 10)).toBe(true);
    expect(overImageLimit(10, 10)).toBe(false);
    expect(overImageLimit(99, null)).toBe(false);
    expect(imageLimitNote(10)).toBe("Only the first 10 photos were kept.");
  });

  it("keeps saved photos on import and hides the cruise stay only for the deal finder", () => {
    expect(quoteFormVariantRules("deal-finder", false)).toMatchObject({ keepSavedImagesOnImport: true, showCruiseStay: false });
    expect(quoteFormVariantRules("quote", false)).toMatchObject({ keepSavedImagesOnImport: false, showCruiseStay: true });
  });
});
