import { describe, expect, it } from "vitest";
import { SECTION_CATEGORY, SECTION_LABEL, categoryForSection, isUploadableSection, sectionForCategory } from "./booking-documents";

describe("sectionForCategory", () => {
  it.each([
    ["Booking confirmation", "confirmation"],
    ["Tickets", "tickets"],
    ["Boarding passes", "boarding"],
    ["Hotel vouchers", "vouchers"],
  ] as const)("%s is the %s section", (category, section) => {
    expect(sectionForCategory(category)).toBe(section);
  });

  it("trims and ignores case", () => {
    expect(sectionForCategory("  tickets ")).toBe("tickets");
    expect(sectionForCategory("BOARDING PASSES")).toBe("boarding");
    expect(sectionForCategory("hotel VOUCHERS")).toBe("vouchers");
  });

  it("anything else, including null, blank and near-misses, is other", () => {
    expect(sectionForCategory(null)).toBe("other");
    expect(sectionForCategory(undefined)).toBe("other");
    expect(sectionForCategory("")).toBe("other");
    expect(sectionForCategory("   ")).toBe("other");
    expect(sectionForCategory("Passport")).toBe("other");
    expect(sectionForCategory("Ticket")).toBe("other");
    expect(sectionForCategory("Boarding pass")).toBe("other");
  });
});

describe("categoryForSection", () => {
  it("is the canonical label for the four sections and null for other", () => {
    expect(categoryForSection("confirmation")).toBe("Booking confirmation");
    expect(categoryForSection("tickets")).toBe("Tickets");
    expect(categoryForSection("boarding")).toBe("Boarding passes");
    expect(categoryForSection("vouchers")).toBe("Hotel vouchers");
    expect(categoryForSection("other")).toBeNull();
  });

  it("round-trips with sectionForCategory", () => {
    for (const section of Object.keys(SECTION_CATEGORY) as Array<keyof typeof SECTION_CATEGORY>) {
      expect(sectionForCategory(categoryForSection(section))).toBe(section);
    }
  });
});

describe("isUploadableSection / labels", () => {
  it("only the four real sections can be uploaded to", () => {
    expect(isUploadableSection("tickets")).toBe(true);
    expect(isUploadableSection("other")).toBe(false);
    expect(isUploadableSection("nope")).toBe(false);
    expect(isUploadableSection(undefined)).toBe(false);
    expect(isUploadableSection("toString")).toBe(false);
  });

  it("has a label for every section, other included", () => {
    expect(SECTION_LABEL.other).toBe("Other documents");
    expect(SECTION_LABEL.vouchers).toBe("Hotel vouchers");
  });
});
